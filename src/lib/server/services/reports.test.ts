import assert from 'node:assert/strict';
import { client, db } from '../db';
import {
	categories,
	customers,
	inventoryMovements,
	maintenanceRecords,
	payments,
	products,
	productVariants,
	rentalItems,
	rentalTransactions,
	reservationItems,
	reservations,
	returnInspections,
	returns
} from '../db/schema';
import { getDashboard, getReport, reportCsv } from './reports';

const suffix = crypto.randomUUID().slice(0, 8);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const startDate = new Date(`${today}T00:00:00Z`);
startDate.setUTCDate(startDate.getUTCDate() - 6);
const boundary = new Date(`${startDate.toISOString().slice(0, 10)}T00:00:00+07:00`);
const [category] = await db
	.insert(categories)
	.values({ name: `Laporan ${suffix}` })
	.returning();
const productName = `=Tenda, "A"\n${suffix}`;
const [product] = await db
	.insert(products)
	.values({
		categoryId: category.id,
		name: productName,
		sku: `REP-${suffix}`,
		trackingMode: 'quantity'
	})
	.returning();
const [variant] = await db
	.insert(productVariants)
	.values({
		productId: product.id,
		name: 'Standar',
		sku: `REP-${suffix}-S`,
		packagePrice: 100_000,
		extraDailyPrice: 10_000
	})
	.returning();
const [customer] = await db
	.insert(customers)
	.values({
		code: `CUS-REP-${suffix}`,
		name: 'Pelanggan Laporan',
		phone: '081234567899',
		address: 'Yogyakarta'
	})
	.returning();

async function transaction(code: string, status: 'Selesai' | 'Dibatalkan', completedAt: Date) {
	const [row] = await db
		.insert(rentalTransactions)
		.values({
			code,
			customerId: customer.id,
			startDate: '2026-01-01',
			returnDate: '2026-01-03',
			status,
			discount: 10_000,
			deposit: 50_000,
			completedAt
		})
		.returning();
	const [item] = await db
		.insert(rentalItems)
		.values({
			transactionId: row.id,
			variantId: variant.id,
			productName,
			variantName: 'Standar',
			quantity: 2,
			packagePrice: 100_000,
			extraDailyPrice: 10_000
		})
		.returning();
	return { row, item };
}

const included = await transaction(`REP-IN-${suffix}`, 'Selesai', boundary);
const [completedReturn] = await db
	.insert(returns)
	.values({
		transactionId: included.row.id,
		status: 'Selesai',
		actualReturnDate: '2026-01-04',
		manualFee: 40_000,
		manualFeeReason: 'Biaya khusus',
		completedAt: boundary
	})
	.returning();
await db.insert(returnInspections).values({
	returnId: completedReturn.id,
	rentalItemId: included.item.id,
	condition: 'Rusak ringan',
	quantity: 1,
	damageFee: 20_000,
	lostFee: 0,
	inspected: true
});
await db.insert(returnInspections).values({
	returnId: completedReturn.id,
	rentalItemId: included.item.id,
	condition: 'Hilang',
	quantity: 1,
	damageFee: 0,
	lostFee: 30_000,
	inspected: true
});
await db.insert(payments).values([
	{
		transactionId: included.row.id,
		amount: 50_000,
		method: 'Tunai',
		kind: 'deposit'
	},
	{
		transactionId: included.row.id,
		amount: 10_000,
		method: 'Tunai',
		kind: 'refund'
	}
]);
await transaction(`REP-OUT-${suffix}`, 'Selesai', new Date(boundary.getTime() - 1));
await transaction(`REP-CANCEL-${suffix}`, 'Dibatalkan', boundary);

await assert.rejects(getReport('1 tahun' as never));
const report = await getReport('7 hari');
const productRow = report.products.find((row) => row.name === productName);
assert.equal(productRow?.rentals, 1);
assert.equal(productRow?.revenue, 300_000);
assert.equal(report.revenue.reduce((sum, row) => sum + row.revenue, 0) >= 300_000, true);
const csv = await reportCsv('7 hari');
assert.match(csv, /"'=Tenda, ""A""\n[^\n]+"/);
assert.match(csv, /300000/);

await db.insert(inventoryMovements).values(
	['Stok awal', 'Penambahan stok'].map((reason) => ({
		variantId: variant.id,
		quantity: 1,
		type: 'seed',
		reason
	}))
);
const [booking] = await db
	.insert(reservations)
	.values({
		code: `REP-BOOK-${suffix}`,
		customerId: customer.id,
		startDate: today,
		returnDate: today,
		pickupTime: '10:00',
		status: 'Dikonfirmasi'
	})
	.returning();
await db.insert(reservationItems).values({
	reservationId: booking.id,
	variantId: variant.id,
	quantity: 2,
	productName,
	variantName: 'Standar',
	packagePrice: 100_000,
	extraDailyPrice: 10_000
});
await db.insert(maintenanceRecords).values({
	variantId: variant.id,
	status: 'Selesai',
	damageLevel: 'Ringan',
	issue: 'Audit perawatan',
	source: 'Pemeriksaan rutin',
	location: 'Area perawatan',
	estimatedCost: 50_000,
	actualCost: 0,
	completedAt: boundary
});
const { attention, activities } = await getDashboard();
const lowStock = attention.find((row) => row.id === product.id);
assert.equal(lowStock?.available, 0);
assert.equal(lowStock?.stock, 2);
assert.equal(lowStock?.status, 'Habis');
const updatedReport = await getReport('7 hari');
assert.equal(updatedReport.maintenance.find((row) => row.label === category.name)?.cost, 0);
assert.ok(activities.filter(({ title }) => title === 'Pergerakan stok').length > 1);
assert.equal(new Set(activities.map(({ id }) => id)).size, activities.length);
assert.ok(activities.every(({ time }) => time !== 'Invalid Date'));

console.log('reports-service: ok');
await client.end();
