import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { client, db } from '../src/lib/server/db';
import {
	categories,
	customers,
	inventoryMovements,
	inventoryUnits,
	maintenanceRecords,
	payments,
	products,
	productVariants,
	rentalItems,
	rentalItemUnits,
	rentalTransactions,
	reservationItems,
	reservations,
	returns
} from '../src/lib/server/db/schema';

if (!process.env.SEED_ADMIN_PASSWORD) throw new Error('SEED_ADMIN_PASSWORD is not set');

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const day = (offset: number) => {
	const date = new Date(`${today}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + offset);
	return date.toISOString().slice(0, 10);
};

await db.transaction(async (tx) => {
	const categoryRows = await tx
		.insert(categories)
		.values([{ name: 'Tenda' }, { name: 'Sepatu' }, { name: 'Tas & Carrier' }])
		.returning();
	const categoryIds = new Map(categoryRows.map((row) => [row.name, row.id]));

	const customerRows = await tx
		.insert(customers)
		.values([
			{
				code: 'CUS-0001',
				name: 'Alya Rahma',
				phone: '0851-2244-6688',
				email: 'alya@example.com',
				address: 'Yogyakarta',
				identityNumber: '3400000000000001',
				emergencyContact: '0851-0000-1111',
				notes: ''
			},
			{
				code: 'CUS-0002',
				name: 'Bagas Wicaksono',
				phone: '0878-5511-2200',
				email: 'bagas@example.com',
				address: 'Sleman',
				identityNumber: '3400000000000002',
				emergencyContact: '0878-0000-2222',
				notes: ''
			}
		])
		.returning();

	async function product(
		name: string,
		sku: string,
		category: string,
		trackingMode: 'quantity' | 'unit',
		variants: { name: string; sku: string; price: number; extra: number; stock: number }[]
	) {
		const [row] = await tx
			.insert(products)
			.values({
				categoryId: categoryIds.get(category)!,
				name,
				sku,
				trackingMode,
				description: `${name} untuk kegiatan outdoor.`
			})
			.returning();
		const variantRows = await tx
			.insert(productVariants)
			.values(
				variants.map((variant) => ({
					productId: row.id,
					name: variant.name,
					sku: variant.sku,
					packagePrice: variant.price,
					extraDailyPrice: variant.extra
				}))
			)
			.returning();
		if (trackingMode === 'quantity')
			await tx.insert(inventoryMovements).values(
				variantRows.map((variant, index) => ({
					variantId: variant.id,
					quantity: variants[index].stock,
					type: 'seed',
					reason: 'Stok awal'
				}))
			);
		return { row, variantRows };
	}

	const tenda = await product('Tenda Dome', 'TENDA-DOME', 'Tenda', 'quantity', [
		{ name: '2 Orang', sku: 'TENDA-DOME-2', price: 150_000, extra: 30_000, stock: 4 },
		{ name: '4 Orang', sku: 'TENDA-DOME-4', price: 200_000, extra: 40_000, stock: 3 }
	]);
	const sepatu = await product('Sepatu Hiking', 'SEPATU-HIKING', 'Sepatu', 'quantity', [
		{ name: '39', sku: 'SEPATU-HIKING-39', price: 85_000, extra: 25_000, stock: 5 },
		{ name: '40', sku: 'SEPATU-HIKING-40', price: 85_000, extra: 25_000, stock: 5 }
	]);
	const carrier = await product('Carrier 60L', 'CARRIER-60L', 'Tas & Carrier', 'unit', [
		{ name: 'Standar', sku: 'CARRIER-60L-S', price: 120_000, extra: 35_000, stock: 0 }
	]);
	const carrierUnits = await tx
		.insert(inventoryUnits)
		.values([
			{ variantId: carrier.variantRows[0].id, code: 'CAR-60L-01', location: 'Rak A' },
			{ variantId: carrier.variantRows[0].id, code: 'CAR-60L-02', location: 'Rak A' }
		])
		.returning();

	const [reservation] = await tx
		.insert(reservations)
		.values({
			code: 'RSV-SEED-001',
			customerId: customerRows[0].id,
			startDate: day(1),
			returnDate: day(3),
			pickupTime: '08:00',
			status: 'Dikonfirmasi',
			deposit: 100_000,
			notes: 'Ambil pagi.'
		})
		.returning();
	await tx.insert(reservationItems).values({
		reservationId: reservation.id,
		variantId: tenda.variantRows[0].id,
		productName: 'Tenda Dome',
		variantName: '2 Orang',
		quantity: 1,
		packagePrice: 150_000,
		extraDailyPrice: 30_000
	});

	const [active] = await tx
		.insert(rentalTransactions)
		.values({
			code: 'RNT-SEED-001',
			customerId: customerRows[1].id,
			startDate: day(-1),
			returnDate: day(2),
			status: 'Sedang disewa',
			paymentMethod: 'Tunai',
			deposit: 50_000
		})
		.returning();
	const [activeItem] = await tx
		.insert(rentalItems)
		.values({
			transactionId: active.id,
			variantId: sepatu.variantRows[0].id,
			productName: 'Sepatu Hiking',
			variantName: '39',
			quantity: 1,
			packagePrice: 85_000,
			extraDailyPrice: 25_000
		})
		.returning();
	void activeItem;
	await tx.insert(payments).values([
		{ transactionId: active.id, amount: 85_000, method: 'Tunai', kind: 'rental' },
		{ transactionId: active.id, amount: 50_000, method: 'Tunai', kind: 'deposit' }
	]);

	const [finished] = await tx
		.insert(rentalTransactions)
		.values({
			code: 'RNT-SEED-002',
			customerId: customerRows[0].id,
			startDate: day(-5),
			returnDate: day(-3),
			status: 'Selesai',
			paymentMethod: 'Transfer',
			deposit: 100_000,
			completedAt: new Date()
		})
		.returning();
	const [finishedItem] = await tx
		.insert(rentalItems)
		.values({
			transactionId: finished.id,
			variantId: carrier.variantRows[0].id,
			productName: 'Carrier 60L',
			variantName: 'Standar',
			quantity: 1,
			packagePrice: 120_000,
			extraDailyPrice: 35_000
		})
		.returning();
	await tx.insert(rentalItemUnits).values({
		rentalItemId: finishedItem.id,
		unitId: carrierUnits[0].id
	});
	await tx.insert(payments).values([
		{ transactionId: finished.id, amount: 120_000, method: 'Transfer', kind: 'rental' },
		{ transactionId: finished.id, amount: 100_000, method: 'Transfer', kind: 'deposit' },
		{ transactionId: finished.id, amount: 100_000, method: 'Transfer', kind: 'refund' }
	]);
	await tx
		.insert(returns)
		.values({
			transactionId: finished.id,
			status: 'Selesai',
			actualReturnDate: day(-3),
			completedAt: new Date()
		})
		.returning();
	await tx.insert(maintenanceRecords).values({
		unitId: carrierUnits[1].id,
		variantId: carrier.variantRows[0].id,
		status: 'Menunggu perbaikan',
		damageLevel: 'Ringan',
		issue: 'Resleting perlu diperiksa',
		source: 'Pemeriksaan rutin',
		location: 'Area perawatan'
	});
});

const auth = betterAuth({
	baseURL: process.env.ORIGIN,
	secret: process.env.BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'pg' }),
	emailAndPassword: { enabled: true }
});
try {
	await auth.api.signUpEmail({
		body: {
			name: 'Admin OutdoorPOS',
			email: 'admin@outdoorpos.id',
			password: process.env.SEED_ADMIN_PASSWORD
		}
	});
} catch (error) {
	if (!(error instanceof Error) || !error.message.toLowerCase().includes('exist')) throw error;
}

console.log('database seed: ok');
await client.end();
