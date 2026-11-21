import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	inventoryMovements,
	inventoryUnits,
	maintenanceRecords,
	payments,
	products,
	productVariants,
	rentalItems,
	rentalItemUnits,
	rentalTransactions,
	returnInspections,
	returns
} from '../db/schema';
import { lateDays, lateFee, returnFinancials } from '#lib/returns/calculation';
import type { ReturnCondition, ReturnInspection, ReturnStatus } from '#lib/returns/types';
import { getTransaction, listTransactions } from './transactions';

type InspectionInput = {
	id?: string;
	rentalItemId: string;
	unitId?: string | null;
	condition: ReturnCondition;
	quantity: number;
	damageFee: number;
	lostFee: number;
	notes: string;
	inspected: boolean;
};
export class ReturnError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}
const conditions = new Set<ReturnCondition>([
	'Baik',
	'Perlu dibersihkan',
	'Rusak ringan',
	'Rusak berat',
	'Hilang'
]);
function validateRow(row: InspectionInput) {
	if (
		!conditions.has(row.condition) ||
		!Number.isInteger(row.quantity) ||
		row.quantity < 1 ||
		!Number.isInteger(row.damageFee) ||
		row.damageFee < 0 ||
		!Number.isInteger(row.lostFee) ||
		row.lostFee < 0
	)
		throw new ReturnError('Baris pemeriksaan tidak valid');
	if (row.unitId && row.quantity !== 1)
		throw new ReturnError('Pemeriksaan unit harus satu per baris');
}
async function ensureReturn(
	tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
	transactionId: string
) {
	let [record] = await tx
		.select()
		.from(returns)
		.where(eq(returns.transactionId, transactionId))
		.for('update');
	if (!record) [record] = await tx.insert(returns).values({ transactionId }).returning();
	if (record.status === 'Selesai') throw new ReturnError('Pengembalian sudah selesai', 409);
	return record;
}

export async function saveInspections(
	input: { transactionId: string; rows: InspectionInput[] },
	_actorId: string | null
) {
	if (!input.rows.length) throw new ReturnError('Minimal satu pemeriksaan wajib diisi');
	input.rows.forEach(validateRow);
	return db.transaction(async (tx) => {
		const [transaction] = await tx
			.select()
			.from(rentalTransactions)
			.where(eq(rentalTransactions.id, input.transactionId))
			.for('update');
		if (!transaction) throw new ReturnError('Transaksi tidak ditemukan', 404);
		if (transaction.status !== 'Sedang disewa')
			throw new ReturnError('Transaksi tidak dapat dikembalikan', 409);
		const record = await ensureReturn(tx, input.transactionId);
		const items = await tx
			.select()
			.from(rentalItems)
			.where(eq(rentalItems.transactionId, input.transactionId));
		const saved: (typeof returnInspections.$inferSelect)[] = [];
		for (const row of input.rows) {
			const item = items.find((candidate) => candidate.id === row.rentalItemId);
			if (!item) throw new ReturnError('Barang sewa tidak ditemukan', 404);
			if (row.unitId) {
				const [assignment] = await tx
					.select()
					.from(rentalItemUnits)
					.where(
						and(eq(rentalItemUnits.rentalItemId, item.id), eq(rentalItemUnits.unitId, row.unitId))
					);
				if (!assignment) throw new ReturnError('Unit tidak termasuk transaksi', 409);
			}
			const values = {
				rentalItemId: row.rentalItemId,
				unitId: row.unitId ?? null,
				condition: row.condition,
				quantity: row.quantity,
				damageFee: row.damageFee,
				lostFee: row.lostFee,
				notes: row.notes.trim(),
				inspected: row.inspected
			};
			if (row.id) {
				const [updated] = await tx
					.update(returnInspections)
					.set(values)
					.where(and(eq(returnInspections.id, row.id), eq(returnInspections.returnId, record.id)))
					.returning();
				if (!updated) throw new ReturnError('Pemeriksaan tidak ditemukan', 404);
				saved.push(updated);
			} else
				saved.push(
					(
						await tx
							.insert(returnInspections)
							.values({ returnId: record.id, ...values })
							.returning()
					)[0]
				);
		}
		const all = await tx
			.select()
			.from(returnInspections)
			.where(eq(returnInspections.returnId, record.id));
		for (const item of items)
			if (
				all
					.filter((row) => row.rentalItemId === item.id)
					.reduce((sum, row) => sum + row.quantity, 0) > item.quantity
			)
				throw new ReturnError('Jumlah pemeriksaan melebihi barang sewa', 409);
		return saved;
	});
}

export async function finalizeReturn(
	input: {
		transactionId: string;
		actualReturnDate: string;
		manualFee: number;
		manualFeeReason: string;
		notes: string;
	},
	actorId: string | null
) {
	if (
		!/^\d{4}-\d{2}-\d{2}$/.test(input.actualReturnDate) ||
		!Number.isInteger(input.manualFee) ||
		input.manualFee < 0
	)
		throw new ReturnError('Data finalisasi tidak valid');
	if (input.manualFee > 0 && !input.manualFeeReason.trim())
		throw new ReturnError('Alasan biaya manual wajib diisi');
	return db.transaction(async (tx) => {
		const [transaction] = await tx
			.select()
			.from(rentalTransactions)
			.where(eq(rentalTransactions.id, input.transactionId))
			.for('update');
		if (!transaction) throw new ReturnError('Transaksi tidak ditemukan', 404);
		const record = await ensureReturn(tx, input.transactionId);
		const items = await tx
			.select()
			.from(rentalItems)
			.where(eq(rentalItems.transactionId, transaction.id));
		const inspections = await tx
			.select()
			.from(returnInspections)
			.where(eq(returnInspections.returnId, record.id))
			.for('update');
		for (const item of items) {
			const rows = inspections.filter((row) => row.rentalItemId === item.id);
			if (
				rows.reduce((sum, row) => sum + row.quantity, 0) !== item.quantity ||
				rows.some((row) => !row.inspected)
			)
				throw new ReturnError('Semua barang wajib diperiksa sesuai jumlah sewa', 409);
		}
		const variantIds = [...new Set(items.map((item) => item.variantId))].sort();
		await tx
			.select()
			.from(productVariants)
			.where(inArray(productVariants.id, variantIds))
			.orderBy(asc(productVariants.id))
			.for('update');
		const unitIds = inspections.flatMap((row) => (row.unitId ? [row.unitId] : [])).sort();
		if (unitIds.length)
			await tx
				.select()
				.from(inventoryUnits)
				.where(inArray(inventoryUnits.id, unitIds))
				.orderBy(asc(inventoryUnits.id))
				.for('update');
		await tx
			.select()
			.from(payments)
			.where(eq(payments.transactionId, transaction.id))
			.for('update');
		for (const inspection of inspections) {
			const item = items.find((candidate) => candidate.id === inspection.rentalItemId)!;
			if (inspection.unitId) {
				if (inspection.condition === 'Hilang')
					await tx
						.update(inventoryUnits)
						.set({ archivedAt: new Date(), condition: 'Rusak' })
						.where(eq(inventoryUnits.id, inspection.unitId));
				else if (inspection.condition !== 'Baik') {
					await tx
						.update(inventoryUnits)
						.set({ condition: 'Perlu pemeriksaan' })
						.where(eq(inventoryUnits.id, inspection.unitId));
					await tx.insert(maintenanceRecords).values({
						unitId: inspection.unitId,
						variantId: item.variantId,
						sourceReturnId: record.id,
						quantity: 1,
						damageLevel:
							inspection.condition === 'Rusak berat'
								? 'Berat'
								: inspection.condition === 'Rusak ringan'
									? 'Sedang'
									: 'Ringan',
						issue: inspection.notes || inspection.condition,
						source: 'Pengembalian',
						location: 'Area pemeriksaan',
						createdBy: actorId
					});
				}
			} else if (inspection.condition === 'Hilang' || inspection.condition === 'Rusak berat')
				await tx.insert(inventoryMovements).values({
					variantId: item.variantId,
					quantity: -inspection.quantity,
					type: 'return-loss',
					reason: inspection.notes || inspection.condition,
					actorId
				});
			else if (inspection.condition !== 'Baik')
				await tx.insert(maintenanceRecords).values({
					variantId: item.variantId,
					sourceReturnId: record.id,
					quantity: inspection.quantity,
					damageLevel: inspection.condition === 'Rusak ringan' ? 'Sedang' : 'Ringan',
					issue: inspection.notes || inspection.condition,
					source: 'Pengembalian',
					location: 'Area pemeriksaan',
					createdBy: actorId
				});
		}
		const transactionView = await getTransaction(transaction.id);
		if (!transactionView) throw new ReturnError('Transaksi tidak ditemukan', 404);
		const lateCharge = lateFee(
			transactionView.items,
			lateDays(transaction.returnDate, input.actualReturnDate)
		);
		const damage = inspections.reduce((sum, row) => sum + row.damageFee, 0);
		const lost = inspections.reduce((sum, row) => sum + row.lostFee, 0);
		const financials = returnFinancials(
			transaction.deposit,
			lateCharge,
			damage,
			lost,
			input.manualFee
		);
		if (financials.depositRefund > 0)
			await tx.insert(payments).values({
				transactionId: transaction.id,
				amount: financials.depositRefund,
				method: transaction.paymentMethod,
				kind: 'refund',
				note: 'Pengembalian deposit',
				actorId
			});
		if (financials.additionalPayment > 0)
			await tx.insert(payments).values({
				transactionId: transaction.id,
				amount: financials.additionalPayment,
				method: transaction.paymentMethod,
				kind: 'charge',
				note: 'Biaya pengembalian',
				actorId
			});
		await tx
			.update(returns)
			.set({
				status: 'Selesai',
				actualReturnDate: input.actualReturnDate,
				manualFee: input.manualFee,
				manualFeeReason: input.manualFeeReason.trim() || null,
				notes: input.notes.trim(),
				completedAt: new Date(),
				completedBy: actorId
			})
			.where(eq(returns.id, record.id));
		await tx
			.update(rentalTransactions)
			.set({ status: 'Selesai', completedAt: new Date() })
			.where(eq(rentalTransactions.id, transaction.id));
		return { financials };
	});
}

export async function getReturn(transactionId: string) {
	const transaction = await getTransaction(transactionId);
	if (!transaction) return undefined;
	const [record] = await db.select().from(returns).where(eq(returns.transactionId, transactionId));
	const inspections = record
		? await db
				.select()
				.from(returnInspections)
				.where(eq(returnInspections.returnId, record.id))
				.orderBy(returnInspections.createdAt)
		: [];
	const unitIds = inspections.flatMap((row) => (row.unitId ? [row.unitId] : []));
	const units = unitIds.length
		? await db.select().from(inventoryUnits).where(inArray(inventoryUnits.id, unitIds))
		: [];
	return {
		transaction,
		id: record?.id,
		status: (record?.status ?? 'Menunggu') as ReturnStatus,
		actualReturnDate: record?.actualReturnDate ?? undefined,
		manualFee: record?.manualFee ?? 0,
		manualFeeReason: record?.manualFeeReason ?? '',
		notes: record?.notes ?? '',
		completedAt: record?.completedAt?.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
		inspections: inspections.map((row): ReturnInspection & { unitId?: string } => {
			const item = transaction.items.find((candidate) => candidate.id === row.rentalItemId)!;
			return {
				id: row.id,
				rentalItemId: row.rentalItemId,
				unitId: row.unitId ?? undefined,
				productName: item.productName,
				variantName: item.variantName,
				unitCode: units.find((unit) => unit.id === row.unitId)?.code,
				expectedQuantity: row.quantity,
				returnedQuantity: row.condition === 'Hilang' ? 0 : row.quantity,
				lostQuantity: row.condition === 'Hilang' ? row.quantity : 0,
				condition: row.condition as ReturnCondition,
				damageFee: row.damageFee,
				lostFee: row.lostFee,
				notes: row.notes,
				inspected: row.inspected
			};
		})
	};
}

export async function listReturns() {
	const transactions = (await listTransactions()).filter((transaction) =>
		['Sedang disewa', 'Terlambat', 'Selesai'].includes(transaction.status)
	);
	const records = await db.select().from(returns);
	const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
	return transactions.map((transaction) => {
		const record = records.find((item) => item.transactionId === transaction.id);
		return {
			transaction,
			transactionId: transaction.id,
			status: (record?.status === 'Selesai'
				? 'Selesai'
				: transaction.returnDate < today
					? 'Terlambat'
					: transaction.returnDate === today
						? 'Jatuh tempo'
						: 'Menunggu') as ReturnStatus,
			actualReturnDate: record?.actualReturnDate ?? undefined,
			completedAt: record?.completedAt?.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
		};
	});
}
