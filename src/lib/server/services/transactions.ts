import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	customers,
	inventoryMovements,
	inventoryUnits,
	payments,
	products,
	productVariants,
	rentalItems,
	rentalItemUnits,
	rentalTransactions,
	reservationItems,
	reservations
} from '../db/schema';
import type { RentalTransaction, TransactionStatus } from '#lib/transactions/types';
import { rentalSubtotal } from '#lib/transactions/calculation';
import { listProducts } from './inventory';
import { isPaymentMethod, isRentalDate as validDate, isRentalId, isRupiah } from './rental-input';

type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ItemInput = { variantId: string; quantity: number };
export type TransactionInput = {
	customerId: string;
	startDate: string;
	returnDate: string;
	discount: number;
	deposit: number;
	paymentMethod: string;
	notes: string;
	items: ItemInput[];
};
export class TransactionError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

function normalize(input: TransactionInput) {
	if (
		!input ||
		!isRentalId(input.customerId) ||
		typeof input.notes !== 'string' ||
		typeof input.paymentMethod !== 'string'
	)
		throw new TransactionError('Data transaksi tidak valid');
	if (
		!validDate(input.startDate) ||
		!validDate(input.returnDate) ||
		input.returnDate < input.startDate
	)
		throw new TransactionError('Periode transaksi tidak valid');
	if (!isRupiah(input.discount) || !isRupiah(input.deposit))
		throw new TransactionError('Nilai transaksi tidak valid');
	if (!Array.isArray(input.items) || !input.items.length)
		throw new TransactionError('Minimal satu barang wajib dipilih');
	const items = new Map<string, number>();
	for (const item of input.items) {
		if (!item || !isRentalId(item.variantId) || !isRupiah(item.quantity) || item.quantity < 1)
			throw new TransactionError('Barang transaksi tidak valid');
		items.set(item.variantId, (items.get(item.variantId) ?? 0) + item.quantity);
	}
	return {
		...input,
		paymentMethod: input.paymentMethod.trim() || '-',
		notes: input.notes.trim(),
		items: [...items].map(([variantId, quantity]) => ({ variantId, quantity }))
	};
}

async function lockVariants(tx: Executor, variantIds: string[]) {
	const ids = [...new Set(variantIds)].sort();
	const rows = await tx
		.select({ variant: productVariants, product: products })
		.from(productVariants)
		.innerJoin(products, eq(products.id, productVariants.productId))
		.where(
			and(
				inArray(productVariants.id, ids),
				isNull(productVariants.archivedAt),
				isNull(products.archivedAt)
			)
		)
		.orderBy(asc(productVariants.id))
		.for('update');
	if (rows.length !== ids.length) throw new TransactionError('Varian tidak ditemukan', 404);
	return rows;
}

async function assertCustomer(tx: Executor, customerId: string) {
	const [customer] = await tx
		.select()
		.from(customers)
		.where(eq(customers.id, customerId))
		.for('update');
	if (!customer) throw new TransactionError('Pelanggan tidak ditemukan', 404);
	if (customer.status !== 'Aktif') throw new TransactionError('Pelanggan diblokir', 409);
	return customer;
}

async function assertAvailability(
	tx: Executor,
	items: ItemInput[],
	startDate: string,
	returnDate: string
) {
	const ids = items.map((item) => item.variantId);
	const variants = await tx
		.select({ id: productVariants.id, trackingMode: products.trackingMode })
		.from(productVariants)
		.innerJoin(products, eq(products.id, productVariants.productId))
		.where(inArray(productVariants.id, ids));
	const quantityStock = await tx
		.select({
			variantId: inventoryMovements.variantId,
			amount: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int`
		})
		.from(inventoryMovements)
		.where(inArray(inventoryMovements.variantId, ids))
		.groupBy(inventoryMovements.variantId);
	const unitStock = await tx
		.select({ variantId: inventoryUnits.variantId, amount: sql<number>`count(*)::int` })
		.from(inventoryUnits)
		.where(
			and(
				inArray(inventoryUnits.variantId, ids),
				isNull(inventoryUnits.archivedAt),
				eq(inventoryUnits.condition, 'Baik')
			)
		)
		.groupBy(inventoryUnits.variantId);
	const reserved = await tx
		.select({
			variantId: reservationItems.variantId,
			amount: sql<number>`sum(${reservationItems.quantity})::int`
		})
		.from(reservationItems)
		.innerJoin(reservations, eq(reservations.id, reservationItems.reservationId))
		.where(
			and(
				inArray(reservationItems.variantId, ids),
				inArray(reservations.status, ['Draft', 'Dikonfirmasi', 'Siap diambil']),
				sql`${reservations.startDate} <= ${returnDate}`,
				sql`${reservations.returnDate} >= ${startDate}`
			)
		)
		.groupBy(reservationItems.variantId);
	const rented = await tx
		.select({
			variantId: rentalItems.variantId,
			amount: sql<number>`sum(${rentalItems.quantity})::int`
		})
		.from(rentalItems)
		.innerJoin(rentalTransactions, eq(rentalTransactions.id, rentalItems.transactionId))
		.where(
			and(
				inArray(rentalItems.variantId, ids),
				inArray(rentalTransactions.status, ['Reservasi', 'Siap diambil', 'Sedang disewa']),
				sql`${rentalTransactions.startDate} <= ${returnDate}`,
				sql`${rentalTransactions.returnDate} >= ${startDate}`
			)
		)
		.groupBy(rentalItems.variantId);
	const map = (rows: { variantId: string; amount: number }[]) =>
		new Map(rows.map((row) => [row.variantId, row.amount]));
	const quantities = map(quantityStock);
	const units = map(unitStock);
	const reservationsMap = map(reserved);
	const rentalsMap = map(rented);
	for (const item of items) {
		const variant = variants.find((row) => row.id === item.variantId)!;
		const stock =
			variant.trackingMode === 'unit'
				? (units.get(item.variantId) ?? 0)
				: (quantities.get(item.variantId) ?? 0);
		if (
			item.quantity >
			stock - (reservationsMap.get(item.variantId) ?? 0) - (rentalsMap.get(item.variantId) ?? 0)
		)
			throw new TransactionError('Stok tidak tersedia pada periode ini', 409);
	}
}

async function insertItems(
	tx: Executor,
	transactionId: string,
	items: ItemInput[],
	variants: Awaited<ReturnType<typeof lockVariants>>
) {
	return tx
		.insert(rentalItems)
		.values(
			items.map((item) => {
				const row = variants.find(({ variant }) => variant.id === item.variantId)!;
				return {
					transactionId,
					variantId: item.variantId,
					productName: row.product.name,
					variantName: row.variant.name,
					quantity: item.quantity,
					packagePrice: row.variant.packagePrice,
					extraDailyPrice: row.variant.extraDailyPrice
				};
			})
		)
		.returning();
}

export async function createTransaction(
	input: TransactionInput,
	actorId: string | null,
	paid?: number
) {
	const value = normalize(input);
	if (paid !== undefined && !isRupiah(paid))
		throw new TransactionError('Jumlah pembayaran tidak valid');
	if (paid !== undefined && !isPaymentMethod(value.paymentMethod))
		throw new TransactionError('Metode pembayaran tidak valid');
	return db.transaction(async (tx) => {
		await assertCustomer(tx, value.customerId);
		const variants = await lockVariants(
			tx,
			value.items.map((item) => item.variantId)
		);
		await assertAvailability(tx, value.items, value.startDate, value.returnDate);
		const [transaction] = await tx
			.insert(rentalTransactions)
			.values({
				code: `RNT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
				customerId: value.customerId,
				startDate: value.startDate,
				returnDate: value.returnDate,
				status: 'Reservasi',
				paymentMethod: value.paymentMethod,
				discount: value.discount,
				deposit: value.deposit,
				notes: value.notes,
				createdBy: actorId
			})
			.returning();
		const items = await insertItems(tx, transaction.id, value.items, variants);
		if (paid !== undefined) {
			const subtotal = rentalSubtotal(items, value.startDate, value.returnDate);
			const rental = Math.max(0, subtotal - value.discount);
			if (paid > rental + value.deposit)
				throw new TransactionError('Pembayaran melebihi total transaksi');
			const depositPaid = Math.min(paid, value.deposit);
			const receipts = [
				{ kind: 'rental', amount: paid - depositPaid },
				{ kind: 'deposit', amount: depositPaid }
			].filter(({ amount }) => amount > 0);
			if (receipts.length)
				await tx.insert(payments).values(
					receipts.map((receipt) => ({
						...receipt,
						transactionId: transaction.id,
						method: value.paymentMethod,
						actorId
					}))
				);
		}
		return transaction;
	});
}

export async function convertReservation(reservationId: string, actorId: string | null) {
	return db.transaction(async (tx) => {
		const [reservation] = await tx
			.select()
			.from(reservations)
			.where(eq(reservations.id, reservationId))
			.for('update');
		if (!reservation) throw new TransactionError('Reservasi tidak ditemukan', 404);
		if (reservation.status !== 'Siap diambil' || reservation.convertedTransactionId)
			throw new TransactionError('Reservasi tidak dapat dikonversi', 409);
		await assertCustomer(tx, reservation.customerId);
		const items = await tx
			.select()
			.from(reservationItems)
			.where(eq(reservationItems.reservationId, reservationId));
		const variants = await lockVariants(
			tx,
			items.map((item) => item.variantId)
		);
		const [transaction] = await tx
			.insert(rentalTransactions)
			.values({
				code: `RNT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
				customerId: reservation.customerId,
				sourceReservationId: reservation.id,
				startDate: reservation.startDate,
				returnDate: reservation.returnDate,
				status: 'Siap diambil',
				deposit: reservation.deposit,
				notes: reservation.notes,
				createdBy: actorId
			})
			.returning();
		await insertItems(
			tx,
			transaction.id,
			items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
			variants
		);
		await tx
			.update(reservations)
			.set({ status: 'Dikonversi', convertedTransactionId: transaction.id })
			.where(eq(reservations.id, reservation.id));
		await tx
			.update(payments)
			.set({ transactionId: transaction.id, reservationId: null })
			.where(eq(payments.reservationId, reservation.id));
		return transaction;
	});
}

const transitions: Record<string, TransactionStatus[]> = {
	Reservasi: ['Siap diambil', 'Dibatalkan'],
	'Siap diambil': ['Sedang disewa', 'Dibatalkan']
};
export async function transitionTransaction(
	id: string,
	target: TransactionStatus,
	_actorId: string | null
) {
	return db.transaction(async (tx) => {
		const [transaction] = await tx
			.select()
			.from(rentalTransactions)
			.where(eq(rentalTransactions.id, id))
			.for('update');
		if (!transaction) throw new TransactionError('Transaksi tidak ditemukan', 404);
		if (!transitions[transaction.status]?.includes(target))
			throw new TransactionError('Perubahan status tidak valid', 409);
		if (target === 'Sedang disewa') {
			const items = await tx
				.select({
					id: rentalItems.id,
					quantity: rentalItems.quantity,
					trackingMode: products.trackingMode,
					assigned: sql<number>`count(${rentalItemUnits.id})::int`
				})
				.from(rentalItems)
				.innerJoin(productVariants, eq(productVariants.id, rentalItems.variantId))
				.innerJoin(products, eq(products.id, productVariants.productId))
				.leftJoin(rentalItemUnits, eq(rentalItemUnits.rentalItemId, rentalItems.id))
				.where(eq(rentalItems.transactionId, id))
				.groupBy(rentalItems.id, products.trackingMode);
			if (items.some((item) => item.trackingMode === 'unit' && item.assigned !== item.quantity))
				throw new TransactionError('Unit fisik belum lengkap', 409);
			const assignments = await tx
				.select({ unitId: rentalItemUnits.unitId })
				.from(rentalItemUnits)
				.where(
					inArray(
						rentalItemUnits.rentalItemId,
						items.map((item) => item.id)
					)
				);
			const ids = assignments.map(({ unitId }) => unitId);
			if (ids.length) {
				const units = await tx
					.select()
					.from(inventoryUnits)
					.where(inArray(inventoryUnits.id, ids))
					.orderBy(asc(inventoryUnits.id))
					.for('update');
				const held = await tx
					.select({ id: rentalItemUnits.unitId })
					.from(rentalItemUnits)
					.innerJoin(rentalItems, eq(rentalItems.id, rentalItemUnits.rentalItemId))
					.innerJoin(rentalTransactions, eq(rentalTransactions.id, rentalItems.transactionId))
					.where(
						and(
							inArray(rentalItemUnits.unitId, ids),
							ne(rentalTransactions.id, id),
							eq(rentalTransactions.status, 'Sedang disewa')
						)
					)
					.limit(1);
				if (held.length || units.some((unit) => unit.archivedAt || unit.condition !== 'Baik'))
					throw new TransactionError('Unit tidak tersedia untuk diambil', 409);
			}
		}
		const [updated] = await tx
			.update(rentalTransactions)
			.set({ status: target })
			.where(eq(rentalTransactions.id, id))
			.returning();
		return updated;
	});
}

export async function assignUnits(
	transactionId: string,
	assignments: { variantId: string; unitIds: string[] }[],
	_actorId: string | null
) {
	if (
		!Array.isArray(assignments) ||
		!assignments.length ||
		assignments.some(
			(row) =>
				!row ||
				!isRentalId(row.variantId) ||
				!Array.isArray(row.unitIds) ||
				!row.unitIds.every(isRentalId)
		) ||
		new Set(assignments.map((row) => row.variantId)).size !== assignments.length
	)
		throw new TransactionError('Alokasi unit tidak valid');
	return db.transaction(async (tx) => {
		const [transaction] = await tx
			.select()
			.from(rentalTransactions)
			.where(eq(rentalTransactions.id, transactionId))
			.for('update');
		if (!transaction) throw new TransactionError('Transaksi tidak ditemukan', 404);
		if (transaction.status !== 'Siap diambil')
			throw new TransactionError('Unit hanya dapat dipilih saat siap diambil', 409);
		const items = await tx
			.select()
			.from(rentalItems)
			.where(eq(rentalItems.transactionId, transactionId));
		const unitIds = [...new Set(assignments.flatMap((item) => item.unitIds))].sort();
		if (unitIds.length !== assignments.reduce((sum, item) => sum + item.unitIds.length, 0))
			throw new TransactionError('Unit tidak boleh dipilih dua kali');
		const units = unitIds.length
			? await tx
					.select()
					.from(inventoryUnits)
					.where(and(inArray(inventoryUnits.id, unitIds), isNull(inventoryUnits.archivedAt)))
					.orderBy(asc(inventoryUnits.id))
					.for('update')
			: [];
		if (units.length !== unitIds.length || units.some((unit) => unit.condition !== 'Baik'))
			throw new TransactionError('Unit tidak tersedia', 409);
		for (const assignment of assignments) {
			const item = items.find((row) => row.variantId === assignment.variantId);
			if (
				!item ||
				assignment.unitIds.length !== item.quantity ||
				assignment.unitIds.some(
					(id) => units.find((unit) => unit.id === id)?.variantId !== assignment.variantId
				)
			)
				throw new TransactionError('Alokasi unit tidak valid');
		}
		const conflicts = unitIds.length
			? await tx
					.select({ unitId: rentalItemUnits.unitId })
					.from(rentalItemUnits)
					.innerJoin(rentalItems, eq(rentalItems.id, rentalItemUnits.rentalItemId))
					.innerJoin(rentalTransactions, eq(rentalTransactions.id, rentalItems.transactionId))
					.where(
						and(
							inArray(rentalItemUnits.unitId, unitIds),
							ne(rentalTransactions.id, transactionId),
							inArray(rentalTransactions.status, ['Siap diambil', 'Sedang disewa']),
							sql`${rentalTransactions.startDate} <= ${transaction.returnDate}`,
							sql`${rentalTransactions.returnDate} >= ${transaction.startDate}`
						)
					)
			: [];
		if (conflicts.length)
			throw new TransactionError('Unit sudah dialokasikan pada periode ini', 409);
		await tx.delete(rentalItemUnits).where(
			inArray(
				rentalItemUnits.rentalItemId,
				items
					.filter((item) => assignments.some((row) => row.variantId === item.variantId))
					.map((item) => item.id)
			)
		);
		const rows = assignments.flatMap((assignment) => {
			const item = items.find((row) => row.variantId === assignment.variantId)!;
			return assignment.unitIds.map((unitId) => ({ rentalItemId: item.id, unitId }));
		});
		if (rows.length) await tx.insert(rentalItemUnits).values(rows);
	});
}

export async function recordPayment(
	input: {
		transactionId: string;
		amount: number;
		method: string;
		kind: 'rental' | 'deposit' | 'charge' | 'adjustment';
		note?: string;
	},
	actorId: string | null
) {
	if (!isRupiah(input.amount) || input.amount < 1 || !isPaymentMethod(input.method))
		throw new TransactionError('Jumlah atau metode pembayaran tidak valid');
	if (!['rental', 'deposit', 'charge', 'adjustment'].includes(input.kind))
		throw new TransactionError('Jenis pembayaran tidak valid');
	return db.transaction(async (tx) => {
		const [transaction] = await tx
			.select()
			.from(rentalTransactions)
			.where(eq(rentalTransactions.id, input.transactionId))
			.for('update');
		if (!transaction) throw new TransactionError('Transaksi tidak ditemukan', 404);
		if (
			transaction.status === 'Dibatalkan' ||
			(input.kind === 'deposit' && transaction.status === 'Selesai')
		)
			throw new TransactionError('Pembayaran tidak dapat dicatat untuk status ini', 409);
		if (input.kind === 'rental' || input.kind === 'deposit') {
			const [received] = await tx
				.select({ total: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number) })
				.from(payments)
				.where(and(eq(payments.transactionId, transaction.id), eq(payments.kind, input.kind)));
			const items =
				input.kind === 'rental'
					? await tx.select().from(rentalItems).where(eq(rentalItems.transactionId, transaction.id))
					: [];
			const due =
				input.kind === 'deposit'
					? transaction.deposit
					: Math.max(
							0,
							rentalSubtotal(items, transaction.startDate, transaction.returnDate) -
								transaction.discount
						);
			if (received.total + input.amount > due)
				throw new TransactionError('Pembayaran melebihi sisa tagihan');
		}
		const [payment] = await tx
			.insert(payments)
			.values({
				transactionId: input.transactionId,
				amount: input.amount,
				method: input.method.trim() || '-',
				kind: input.kind,
				note: input.note?.trim() ?? '',
				actorId
			})
			.returning();
		await tx
			.update(rentalTransactions)
			.set({ paymentMethod: input.method })
			.where(eq(rentalTransactions.id, transaction.id));
		return payment;
	});
}

async function viewRows(where?: ReturnType<typeof eq>) {
	const rows = await db
		.select({ transaction: rentalTransactions, customer: customers })
		.from(rentalTransactions)
		.innerJoin(customers, eq(customers.id, rentalTransactions.customerId))
		.where(where)
		.orderBy(asc(rentalTransactions.createdAt));
	return Promise.all(
		rows.map(
			async ({ transaction, customer }): Promise<RentalTransaction & { depositPaid: number }> => {
				const items = await db
					.select({ item: rentalItems, productId: products.id })
					.from(rentalItems)
					.innerJoin(productVariants, eq(productVariants.id, rentalItems.variantId))
					.innerJoin(products, eq(products.id, productVariants.productId))
					.where(eq(rentalItems.transactionId, transaction.id));
				const itemIds = items.map(({ item }) => item.id);
				const unitRows = itemIds.length
					? await db
							.select({ rentalItemId: rentalItemUnits.rentalItemId, code: inventoryUnits.code })
							.from(rentalItemUnits)
							.innerJoin(inventoryUnits, eq(inventoryUnits.id, rentalItemUnits.unitId))
							.where(inArray(rentalItemUnits.rentalItemId, itemIds))
					: [];
				const [paidRow] = await db
					.select({
						rental:
							sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.kind} = 'rental'), 0)`.mapWith(
								Number
							),
						deposit:
							sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.kind} = 'deposit'), 0)`.mapWith(
								Number
							)
					})
					.from(payments)
					.where(eq(payments.transactionId, transaction.id));
				const rentalItemsView = items.map(({ item, productId }) => ({
					id: item.id,
					productId,
					productName: item.productName,
					variantId: item.variantId,
					variantName: item.variantName,
					quantity: item.quantity,
					packagePrice: item.packagePrice,
					extraDailyPrice: item.extraDailyPrice,
					unitCodes: unitRows
						.filter((unit) => unit.rentalItemId === item.id)
						.map((unit) => unit.code)
				}));
				const total = Math.max(
					0,
					rentalSubtotal(rentalItemsView, transaction.startDate, transaction.returnDate) -
						transaction.discount
				);
				const paid = paidRow?.rental ?? 0;
				const depositPaid = paidRow?.deposit ?? 0;
				const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
					new Date()
				);
				const status =
					transaction.status === 'Sedang disewa' && transaction.returnDate < today
						? 'Terlambat'
						: transaction.status;
				return {
					id: transaction.id,
					code: transaction.code,
					customerId: customer.id,
					customerName: customer.name,
					customerPhone: customer.phone,
					startDate: transaction.startDate,
					returnDate: transaction.returnDate,
					status: status as TransactionStatus,
					paymentStatus:
						paid >= total && depositPaid >= transaction.deposit
							? 'Lunas'
							: paid + depositPaid > 0
								? 'DP'
								: 'Belum dibayar',
					paymentMethod: transaction.paymentMethod,
					items: rentalItemsView,
					discount: transaction.discount,
					deposit: transaction.deposit,
					paid,
					depositPaid,
					notes: transaction.notes,
					createdAt: transaction.createdAt.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
				};
			}
		)
	);
}
export function listTransactions() {
	return viewRows();
}
export async function getTransaction(id: string) {
	return (await viewRows(eq(rentalTransactions.id, id)))[0];
}

export async function getTransactionFormData() {
	return {
		customers: await db
			.select()
			.from(customers)
			.where(eq(customers.status, 'Aktif'))
			.orderBy(customers.name),
		products: await listProducts()
	};
}

export async function getAssignableUnits(transactionId: string) {
	const transaction = await getTransaction(transactionId);
	if (!transaction) throw new TransactionError('Transaksi tidak ditemukan', 404);
	const variantIds = transaction.items.map((item) => item.variantId);
	return variantIds.length
		? db
				.select()
				.from(inventoryUnits)
				.where(
					and(
						inArray(inventoryUnits.variantId, variantIds),
						isNull(inventoryUnits.archivedAt),
						eq(inventoryUnits.condition, 'Baik')
					)
				)
				.orderBy(inventoryUnits.code)
		: [];
}
