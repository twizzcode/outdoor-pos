import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	customers,
	inventoryMovements,
	inventoryUnits,
	products,
	productVariants,
	rentalItems,
	rentalTransactions,
	reservationItems,
	reservations
} from '../db/schema';
import type { Reservation, ReservationStatus } from '#lib/reservations/types';
import { listProducts } from './inventory';
import { isRentalDate as validDate, isRentalId, isRupiah } from './rental-input';

type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ReservationItemInput = { variantId: string; quantity: number };
export type ReservationInput = {
	customerId: string;
	startDate: string;
	returnDate: string;
	pickupTime: string;
	status: Extract<ReservationStatus, 'Draft' | 'Dikonfirmasi' | 'Siap diambil'>;
	deposit: number;
	notes: string;
	items: ReservationItemInput[];
};
export class ReservationError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

function normalize(input: ReservationInput) {
	if (!input || !isRentalId(input.customerId) || typeof input.notes !== 'string')
		throw new ReservationError('Data reservasi tidak valid');
	if (!['Draft', 'Dikonfirmasi', 'Siap diambil'].includes(input.status))
		throw new ReservationError('Status reservasi tidak valid');
	if (
		!validDate(input.startDate) ||
		!validDate(input.returnDate) ||
		input.returnDate < input.startDate
	)
		throw new ReservationError('Periode reservasi tidak valid');
	if (typeof input.pickupTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.pickupTime))
		throw new ReservationError('Jam pengambilan tidak valid');
	if (!isRupiah(input.deposit)) throw new ReservationError('Deposit tidak valid');
	if (!Array.isArray(input.items) || !input.items.length)
		throw new ReservationError('Minimal satu barang wajib dipilih');
	const items = new Map<string, number>();
	for (const item of input.items) {
		if (!item || !isRentalId(item.variantId) || !isRupiah(item.quantity) || item.quantity < 1)
			throw new ReservationError('Barang reservasi tidak valid');
		items.set(item.variantId, (items.get(item.variantId) ?? 0) + item.quantity);
	}
	return {
		...input,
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
	if (rows.length !== ids.length) throw new ReservationError('Varian tidak ditemukan', 404);
	return rows;
}

async function availability(
	executor: typeof db | Executor,
	variantIds: string[],
	startDate: string,
	returnDate: string,
	excludeReservationId?: string
) {
	if (!validDate(startDate) || !validDate(returnDate) || returnDate < startDate)
		throw new ReservationError('Periode reservasi tidak valid');
	const ids = [...new Set(variantIds)].sort();
	if (!ids.length) return [];
	const variants = await executor
		.select({ id: productVariants.id, trackingMode: products.trackingMode })
		.from(productVariants)
		.innerJoin(products, eq(products.id, productVariants.productId))
		.where(
			and(
				inArray(productVariants.id, ids),
				isNull(productVariants.archivedAt),
				isNull(products.archivedAt)
			)
		);
	if (variants.length !== ids.length) throw new ReservationError('Varian tidak ditemukan', 404);
	const quantityStocks = await executor
		.select({
			variantId: inventoryMovements.variantId,
			amount: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int`
		})
		.from(inventoryMovements)
		.where(inArray(inventoryMovements.variantId, ids))
		.groupBy(inventoryMovements.variantId);
	const unitStocks = await executor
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
	const reservationFilter = [
		inArray(reservationItems.variantId, ids),
		inArray(reservations.status, ['Draft', 'Dikonfirmasi', 'Siap diambil']),
		sql`${reservations.startDate} <= ${returnDate}`,
		sql`${reservations.returnDate} >= ${startDate}`
	];
	if (excludeReservationId) reservationFilter.push(ne(reservations.id, excludeReservationId));
	const reserved = await executor
		.select({
			variantId: reservationItems.variantId,
			amount: sql<number>`sum(${reservationItems.quantity})::int`
		})
		.from(reservationItems)
		.innerJoin(reservations, eq(reservations.id, reservationItems.reservationId))
		.where(and(...reservationFilter))
		.groupBy(reservationItems.variantId);
	const rented = await executor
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
	const quantities = map(quantityStocks);
	const units = map(unitStocks);
	const reservationsByVariant = map(reserved);
	const rentalsByVariant = map(rented);
	return ids.map((variantId) => {
		const variant = variants.find((item) => item.id === variantId)!;
		const stock =
			variant.trackingMode === 'unit'
				? (units.get(variantId) ?? 0)
				: (quantities.get(variantId) ?? 0);
		return {
			variantId,
			available: Math.max(
				0,
				stock - (reservationsByVariant.get(variantId) ?? 0) - (rentalsByVariant.get(variantId) ?? 0)
			)
		};
	});
}

export function getAvailability(
	variantIds: string[],
	startDate: string,
	returnDate: string,
	excludeReservationId?: string
) {
	return availability(db, variantIds, startDate, returnDate, excludeReservationId);
}

async function assertCustomer(tx: Executor, customerId: string) {
	const [customer] = await tx
		.select()
		.from(customers)
		.where(eq(customers.id, customerId))
		.for('update');
	if (!customer) throw new ReservationError('Pelanggan tidak ditemukan', 404);
	if (customer.status !== 'Aktif') throw new ReservationError('Pelanggan diblokir', 409);
}

async function saveItems(
	tx: Executor,
	reservationId: string,
	items: ReservationItemInput[],
	variants: Awaited<ReturnType<typeof lockVariants>>
) {
	await tx.insert(reservationItems).values(
		items.map((item) => {
			const row = variants.find(({ variant }) => variant.id === item.variantId)!;
			return {
				reservationId,
				variantId: item.variantId,
				quantity: item.quantity,
				productName: row.product.name,
				variantName: row.variant.name,
				packagePrice: row.variant.packagePrice,
				extraDailyPrice: row.variant.extraDailyPrice
			};
		})
	);
}

export async function createReservation(input: ReservationInput, actorId: string | null) {
	const value = normalize(input);
	return db.transaction(async (tx) => {
		await assertCustomer(tx, value.customerId);
		const variants = await lockVariants(
			tx,
			value.items.map((item) => item.variantId)
		);
		const available = await availability(
			tx,
			value.items.map((item) => item.variantId),
			value.startDate,
			value.returnDate
		);
		for (const item of value.items)
			if (item.quantity > available.find((row) => row.variantId === item.variantId)!.available)
				throw new ReservationError('Stok tidak tersedia pada periode ini', 409);
		const [reservation] = await tx
			.insert(reservations)
			.values({
				code: `RSV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
				customerId: value.customerId,
				startDate: value.startDate,
				returnDate: value.returnDate,
				pickupTime: value.pickupTime,
				status: value.status,
				deposit: value.deposit,
				notes: value.notes,
				createdBy: actorId
			})
			.returning();
		await saveItems(tx, reservation.id, value.items, variants);
		return reservation;
	});
}

export async function updateReservation(
	id: string,
	input: ReservationInput,
	actorId: string | null
) {
	const value = normalize(input);
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(reservations)
			.where(eq(reservations.id, id))
			.for('update');
		if (!existing) throw new ReservationError('Reservasi tidak ditemukan', 404);
		if (['Dikonversi', 'Dibatalkan'].includes(existing.status))
			throw new ReservationError('Reservasi tidak dapat diubah', 409);
		await assertCustomer(tx, value.customerId);
		const oldItems = await tx
			.select()
			.from(reservationItems)
			.where(eq(reservationItems.reservationId, id));
		const variants = await lockVariants(tx, [
			...oldItems.map((item) => item.variantId),
			...value.items.map((item) => item.variantId)
		]);
		const available = await availability(
			tx,
			value.items.map((item) => item.variantId),
			value.startDate,
			value.returnDate,
			id
		);
		for (const item of value.items)
			if (item.quantity > available.find((row) => row.variantId === item.variantId)!.available)
				throw new ReservationError('Stok tidak tersedia pada periode ini', 409);
		const [reservation] = await tx
			.update(reservations)
			.set({
				customerId: value.customerId,
				startDate: value.startDate,
				returnDate: value.returnDate,
				pickupTime: value.pickupTime,
				status: value.status,
				deposit: value.deposit,
				notes: value.notes,
				createdBy: actorId
			})
			.where(eq(reservations.id, id))
			.returning();
		await tx.delete(reservationItems).where(eq(reservationItems.reservationId, id));
		await saveItems(tx, id, value.items, variants);
		return reservation;
	});
}

const transitions: Record<string, ReservationStatus[]> = {
	Draft: ['Dikonfirmasi', 'Dibatalkan'],
	Dikonfirmasi: ['Siap diambil', 'Dibatalkan'],
	'Siap diambil': ['Dibatalkan']
};
export async function transitionReservation(
	id: string,
	target: ReservationStatus,
	_actorId: string | null
) {
	return db.transaction(async (tx) => {
		const [reservation] = await tx
			.select()
			.from(reservations)
			.where(eq(reservations.id, id))
			.for('update');
		if (!reservation) throw new ReservationError('Reservasi tidak ditemukan', 404);
		if (!transitions[reservation.status]?.includes(target))
			throw new ReservationError('Perubahan status tidak valid', 409);
		const items = await tx
			.select()
			.from(reservationItems)
			.where(eq(reservationItems.reservationId, id));
		if (target !== 'Dibatalkan') {
			await lockVariants(
				tx,
				items.map((item) => item.variantId)
			);
			const available = await availability(
				tx,
				items.map((item) => item.variantId),
				reservation.startDate,
				reservation.returnDate,
				id
			);
			for (const item of items)
				if (item.quantity > available.find((row) => row.variantId === item.variantId)!.available)
					throw new ReservationError('Stok tidak tersedia pada periode ini', 409);
		}
		const [updated] = await tx
			.update(reservations)
			.set({ status: target })
			.where(eq(reservations.id, id))
			.returning();
		return updated;
	});
}

async function viewRows(where?: ReturnType<typeof eq>) {
	const rows = await db
		.select({ reservation: reservations, customer: customers })
		.from(reservations)
		.innerJoin(customers, eq(customers.id, reservations.customerId))
		.where(where)
		.orderBy(asc(reservations.createdAt));
	return Promise.all(
		rows.map(async ({ reservation, customer }): Promise<Reservation> => {
			const items = await db
				.select({ item: reservationItems, productId: products.id })
				.from(reservationItems)
				.innerJoin(productVariants, eq(productVariants.id, reservationItems.variantId))
				.innerJoin(products, eq(products.id, productVariants.productId))
				.where(eq(reservationItems.reservationId, reservation.id));
			return {
				id: reservation.id,
				code: reservation.code,
				customerId: customer.id,
				customerName: customer.name,
				customerPhone: customer.phone,
				startDate: reservation.startDate,
				returnDate: reservation.returnDate,
				pickupTime: reservation.pickupTime.slice(0, 5),
				status: reservation.status as ReservationStatus,
				deposit: reservation.deposit,
				notes: reservation.notes,
				createdAt: reservation.createdAt.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
				items: items.map(({ item, productId }) => ({
					id: item.id,
					productId,
					productName: item.productName,
					variantId: item.variantId,
					variantName: item.variantName,
					quantity: item.quantity,
					packagePrice: item.packagePrice,
					extraDailyPrice: item.extraDailyPrice,
					unitCodes: []
				}))
			};
		})
	);
}
export function listReservations() {
	return viewRows();
}
export async function getReservation(id: string) {
	return (await viewRows(eq(reservations.id, id)))[0];
}

export async function getReservationFormData() {
	const customerRows = await db
		.select()
		.from(customers)
		.where(eq(customers.status, 'Aktif'))
		.orderBy(customers.name);
	const activeTransactions = await db
		.select()
		.from(rentalTransactions)
		.where(inArray(rentalTransactions.status, ['Reservasi', 'Siap diambil', 'Sedang disewa']));
	return {
		customers: customerRows.map((row) => ({
			id: row.id,
			name: row.name,
			phone: row.phone,
			address: row.address,
			status: row.status
		})),
		products: await listProducts(),
		reservations: await listReservations(),
		transactions: await Promise.all(
			activeTransactions.map(async (transaction) => ({
				...transaction,
				customerName: '',
				customerPhone: '',
				paymentStatus: 'Belum dibayar',
				paid: 0,
				createdAt: transaction.createdAt.toISOString(),
				items: (
					await db.select().from(rentalItems).where(eq(rentalItems.transactionId, transaction.id))
				).map((item) => ({ ...item, productId: '', unitCodes: [] }))
			}))
		)
	};
}
