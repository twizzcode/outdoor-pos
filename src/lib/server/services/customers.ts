import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { customers, payments, rentalItems, rentalTransactions } from '../db/schema';
import type { Customer, CustomerMetrics, CustomerStatus } from '#lib/customers/types';
import { validCustomerPhone } from '#lib/customers/calculation';

export type CustomerInput = Omit<Customer, 'id' | 'code' | 'joinedAt'>;
export class CustomerError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}
function duplicateIdentity(error: unknown) {
	const pg = error as { cause?: { constraint_name?: string }; constraint_name?: string } | null;
	return (pg?.cause?.constraint_name ?? pg?.constraint_name) === 'customers_identity_number_unique';
}

function assertStatus(status: CustomerStatus) {
	if (status !== 'Aktif' && status !== 'Diblokir')
		throw new CustomerError('Status pelanggan tidak valid');
}

function normalize(input: CustomerInput) {
	if (
		!input ||
		typeof input.name !== 'string' ||
		typeof input.phone !== 'string' ||
		typeof input.address !== 'string' ||
		typeof input.email !== 'string' ||
		typeof input.identityNumber !== 'string' ||
		typeof input.emergencyContact !== 'string' ||
		typeof input.notes !== 'string'
	)
		throw new CustomerError('Data pelanggan tidak valid');
	assertStatus(input.status);
	const name = input.name.trim();
	const phone = input.phone.trim();
	const address = input.address.trim();
	if (!name || !phone || !address)
		throw new CustomerError('Nama, nomor telepon, dan alamat wajib diisi');
	if (!validCustomerPhone(phone)) throw new CustomerError('Nomor telepon minimal delapan digit');
	if (input.email && !input.email.includes('@'))
		throw new CustomerError('Format email tidak valid');
	return {
		name,
		phone,
		address,
		email: input.email.trim() || null,
		identityNumber: input.identityNumber.trim() || null,
		emergencyContact: input.emergencyContact.trim() || null,
		status: input.status,
		notes: input.notes.trim()
	};
}
function view(row: typeof customers.$inferSelect): Customer {
	return {
		id: row.id,
		code: row.code,
		name: row.name,
		phone: row.phone,
		email: row.email ?? '',
		address: row.address,
		identityNumber: row.identityNumber ?? '',
		emergencyContact: row.emergencyContact ?? '',
		status: row.status as CustomerStatus,
		notes: row.notes,
		joinedAt: row.joinedAt.toLocaleDateString('id-ID', {
			timeZone: 'Asia/Jakarta',
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		})
	};
}
export async function listCustomers() {
	return (await db.select().from(customers).orderBy(customers.name)).map(view);
}
export async function getCustomer(id: string) {
	const [row] = await db.select().from(customers).where(eq(customers.id, id));
	return row ? view(row) : undefined;
}
export async function createCustomer(input: CustomerInput, _actorId: string | null) {
	const normalized = normalize(input);
	try {
		const [row] = await db
			.insert(customers)
			.values({ ...normalized, code: `CUS-${crypto.randomUUID().slice(0, 8).toUpperCase()}` })
			.returning();
		return view(row);
	} catch (error) {
		if (duplicateIdentity(error)) throw new CustomerError('Nomor identitas sudah digunakan', 409);
		throw error;
	}
}
export async function updateCustomer(id: string, input: CustomerInput, _actorId: string | null) {
	try {
		const [row] = await db
			.update(customers)
			.set(normalize(input))
			.where(eq(customers.id, id))
			.returning();
		if (!row) throw new CustomerError('Pelanggan tidak ditemukan', 404);
		return view(row);
	} catch (error) {
		if (error instanceof CustomerError) throw error;
		if (duplicateIdentity(error)) throw new CustomerError('Nomor identitas sudah digunakan', 409);
		throw error;
	}
}
export async function setCustomerNotes(id: string, notes: string) {
	const [row] = await db
		.update(customers)
		.set({ notes: notes.trim(), updatedAt: new Date() })
		.where(eq(customers.id, id))
		.returning({ id: customers.id });
	if (!row) throw new CustomerError('Pelanggan tidak ditemukan', 404);
}

export async function setCustomerStatus(
	id: string,
	status: CustomerStatus,
	_actorId: string | null
) {
	assertStatus(status);
	const [row] = await db.update(customers).set({ status }).where(eq(customers.id, id)).returning();
	if (!row) throw new CustomerError('Pelanggan tidak ditemukan', 404);
	return view(row);
}
export async function getCustomerMetrics(customerId: string): Promise<CustomerMetrics> {
	const rows = await db
		.select({
			id: rentalTransactions.id,
			status: rentalTransactions.status,
			startDate: rentalTransactions.startDate,
			returnDate: rentalTransactions.returnDate,
			discount: rentalTransactions.discount,
			quantity: rentalItems.quantity,
			packagePrice: rentalItems.packagePrice,
			extraDailyPrice: rentalItems.extraDailyPrice
		})
		.from(rentalTransactions)
		.leftJoin(rentalItems, eq(rentalItems.transactionId, rentalTransactions.id))
		.where(eq(rentalTransactions.customerId, customerId));
	const grouped = new Map<string, { status: string; returnDate: string; total: number }>();
	for (const row of rows) {
		const days =
			Math.floor((Date.parse(row.returnDate) - Date.parse(row.startDate)) / 86_400_000) + 1;
		const total = (row.packagePrice ?? 0) + Math.max(0, days - 3) * (row.extraDailyPrice ?? 0);
		const current = grouped.get(row.id) ?? {
			status: row.status,
			returnDate: row.returnDate,
			total: -row.discount
		};
		current.total += total * (row.quantity ?? 0);
		grouped.set(row.id, current);
	}
	const values = [...grouped.values()].filter((item) => item.status !== 'Dibatalkan');
	const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
	return {
		totalTransactions: values.length,
		activeRentals: values.filter((item) =>
			['Reservasi', 'Siap diambil', 'Sedang disewa'].includes(item.status)
		).length,
		totalSpent: values.reduce((sum, item) => sum + Math.max(0, item.total), 0),
		lateRentals: values.filter((item) => item.status === 'Sedang disewa' && item.returnDate < today)
			.length
	};
}
export async function getCustomerTransactions(customerId: string) {
	const transactions = await db
		.select()
		.from(rentalTransactions)
		.where(eq(rentalTransactions.customerId, customerId))
		.orderBy(desc(rentalTransactions.createdAt));
	return Promise.all(
		transactions.map(async (transaction) => {
			const items = await db
				.select()
				.from(rentalItems)
				.where(eq(rentalItems.transactionId, transaction.id));
			const [payment] = await db
				.select({ total: sql<number>`coalesce(sum(${payments.amount}), 0)::int` })
				.from(payments)
				.where(and(eq(payments.transactionId, transaction.id), eq(payments.kind, 'rental')));
			const days =
				Math.floor(
					(Date.parse(transaction.returnDate) - Date.parse(transaction.startDate)) / 86_400_000
				) + 1;
			const total = Math.max(
				0,
				items.reduce(
					(sum, item) =>
						sum +
						(item.packagePrice + item.extraDailyPrice * Math.max(0, days - 3)) * item.quantity,
					0
				) - transaction.discount
			);
			const paid = payment?.total ?? 0;
			return {
				...transaction,
				status:
					transaction.status === 'Sedang disewa' &&
					transaction.returnDate <
						new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
						? 'Terlambat'
						: transaction.status,
				paymentStatus: paid >= total ? 'Lunas' : paid > 0 ? 'DP' : 'Belum dibayar',
				paid,
				items: items.map((item) => ({ ...item, productId: '', unitCodes: [] }))
			};
		})
	);
}
