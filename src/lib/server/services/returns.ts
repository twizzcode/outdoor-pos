import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import {
	inventoryMovements,
	inventoryUnits,
	maintenanceRecords,
	payments,
	productVariants,
	rentalItems,
	rentalItemUnits,
	rentalTransactions,
	returnInspections,
	returns
} from '../db/schema';
import { lateDays, returnFinancials } from '#lib/returns/calculation';
import type { ReturnCondition, ReturnInspection, ReturnStatus } from '#lib/returns/types';
import { getTransaction, listTransactions } from './transactions';
import { isPaymentMethod, isRentalDate, isRentalId, isRupiah } from './rental-input';

const todayJakarta = () =>
	new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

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
		!row ||
		!isRentalId(row.rentalItemId) ||
		(row.id !== undefined && !isRentalId(row.id)) ||
		(row.unitId != null && !isRentalId(row.unitId)) ||
		!conditions.has(row.condition) ||
		!isRupiah(row.quantity) ||
		row.quantity < 1 ||
		!isRupiah(row.damageFee) ||
		!isRupiah(row.lostFee) ||
		typeof row.notes !== 'string' ||
		typeof row.inspected !== 'boolean' ||
		(row.damageFee > 0 && !['Rusak ringan', 'Rusak berat'].includes(row.condition)) ||
		(row.lostFee > 0 && row.condition !== 'Hilang')
	)
		throw new ReturnError('Baris pemeriksaan tidak valid');
	if (row.inspected && row.condition !== 'Baik' && !row.notes.trim())
		throw new ReturnError('Tambahkan catatan untuk kondisi bermasalah');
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
	if (!Array.isArray(input.rows) || !input.rows.length)
		throw new ReturnError('Minimal satu pemeriksaan wajib diisi');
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
		const assignments = await tx
			.select()
			.from(rentalItemUnits)
			.where(
				inArray(
					rentalItemUnits.rentalItemId,
					items.map((item) => item.id)
				)
			);
		const saved: (typeof returnInspections.$inferSelect)[] = [];
		for (const row of input.rows) {
			const item = items.find((candidate) => candidate.id === row.rentalItemId);
			if (!item) throw new ReturnError('Barang sewa tidak ditemukan', 404);
			const units = assignments.filter((assignment) => assignment.rentalItemId === item.id);
			if (units.length ? !units.some((unit) => unit.unitId === row.unitId) : row.unitId)
				throw new ReturnError('Unit tidak termasuk barang sewa', 409);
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
		const units = all.flatMap((row) => (row.unitId ? [row.unitId] : []));
		if (new Set(units).size !== units.length) throw new ReturnError('Unit sudah diperiksa', 409);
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
		paymentMethod?: string;
	},
	actorId: string | null
) {
	if (
		!isRentalDate(input.actualReturnDate) ||
		input.actualReturnDate > todayJakarta() ||
		!isRupiah(input.manualFee) ||
		(input.paymentMethod !== undefined && !isPaymentMethod(input.paymentMethod))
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
		if (transaction.status !== 'Sedang disewa')
			throw new ReturnError('Transaksi tidak dapat dikembalikan', 409);
		if (input.actualReturnDate < transaction.startDate)
			throw new ReturnError('Tanggal pengembalian mendahului tanggal mulai sewa');
		const record = await ensureReturn(tx, input.transactionId);
		const items = await tx
			.select()
			.from(rentalItems)
			.where(eq(rentalItems.transactionId, transaction.id));
		const assignments = await tx
			.select()
			.from(rentalItemUnits)
			.where(
				inArray(
					rentalItemUnits.rentalItemId,
					items.map((item) => item.id)
				)
			);
		const inspections = await tx
			.select()
			.from(returnInspections)
			.where(eq(returnInspections.returnId, record.id))
			.for('update');
		for (const item of items) {
			const rows = inspections.filter((row) => row.rentalItemId === item.id);
			const units = assignments.filter((unit) => unit.rentalItemId === item.id);
			if (
				units.length &&
				(rows.length !== units.length ||
					units.some(
						(unit) => !rows.some((row) => row.unitId === unit.unitId && row.quantity === 1)
					))
			)
				throw new ReturnError('Setiap unit wajib diperiksa tepat sekali', 409);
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
		const receipts = await tx
			.select()
			.from(payments)
			.where(eq(payments.transactionId, transaction.id))
			.for('update');
		const depositReceived = receipts.reduce(
			(total, row) =>
				total + (row.kind === 'deposit' ? row.amount : row.kind === 'refund' ? -row.amount : 0),
			0
		);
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
			else if (inspection.condition !== 'Baik') {
				await tx.insert(inventoryMovements).values({
					variantId: item.variantId,
					quantity: -inspection.quantity,
					type: 'maintenance-out',
					reason: inspection.notes || inspection.condition,
					actorId
				});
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
		}
		const daysLate = lateDays(transaction.returnDate, input.actualReturnDate);
		const lateCharge = items.reduce(
			(sum, item) => sum + item.extraDailyPrice * item.quantity * daysLate,
			0
		);
		const damage = inspections.reduce((sum, row) => sum + row.damageFee, 0);
		const lost = inspections.reduce((sum, row) => sum + row.lostFee, 0);
		const financials = returnFinancials(
			Math.max(0, depositReceived),
			lateCharge,
			damage,
			lost,
			input.manualFee
		);
		if (!isRupiah(financials.depositRefund) || !isRupiah(financials.additionalPayment))
			throw new ReturnError('Nilai penyelesaian melebihi batas');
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
				method: input.paymentMethod ?? transaction.paymentMethod,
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
	if (!transaction || !['Sedang disewa', 'Terlambat', 'Selesai'].includes(transaction.status))
		return undefined;
	const [record] = await db.select().from(returns).where(eq(returns.transactionId, transactionId));
	const inspections = record
		? await db
				.select()
				.from(returnInspections)
				.where(eq(returnInspections.returnId, record.id))
				.orderBy(returnInspections.createdAt)
		: [];
	const units = await db
		.select({
			rentalItemId: rentalItemUnits.rentalItemId,
			id: inventoryUnits.id,
			code: inventoryUnits.code
		})
		.from(rentalItemUnits)
		.innerJoin(inventoryUnits, eq(inventoryUnits.id, rentalItemUnits.unitId))
		.where(
			inArray(
				rentalItemUnits.rentalItemId,
				transaction.items.map((item) => item.id)
			)
		);
	const received = await db
		.select({ kind: payments.kind, amount: payments.amount })
		.from(payments)
		.where(and(eq(payments.transactionId, transactionId), eq(payments.kind, 'deposit')));
	return {
		transaction,
		units,
		depositReceived: received.reduce((total, row) => total + row.amount, 0),
		id: record?.id,
		status: returnStatus(transaction.returnDate, record?.status, todayJakarta()),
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

function returnStatus(returnDate: string, status: string | undefined, today: string): ReturnStatus {
	if (status === 'Selesai') return 'Selesai';
	if (returnDate < today) return 'Terlambat';
	return returnDate === today ? 'Jatuh tempo' : 'Menunggu';
}

export async function listReturns() {
	const transactions = (await listTransactions()).filter((transaction) =>
		['Sedang disewa', 'Terlambat', 'Selesai'].includes(transaction.status)
	);
	const records = await db.select().from(returns);
	const today = todayJakarta();
	return transactions.map((transaction) => {
		const record = records.find((item) => item.transactionId === transaction.id);
		return {
			transaction,
			transactionId: transaction.id,
			status: returnStatus(transaction.returnDate, record?.status, today),
			actualReturnDate: record?.actualReturnDate ?? undefined,
			completedAt: record?.completedAt?.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
		};
	});
}
