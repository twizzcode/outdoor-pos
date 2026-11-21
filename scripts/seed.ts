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
import { customers as customerFixtures } from '../src/lib/customers/mock-data';
import { inventoryProducts, productUnits as unitFixtures } from '../src/lib/inventory/mock-data';
import { maintenanceRecords as maintenanceFixtures } from '../src/lib/maintenance/mock-data';
import { reservations as reservationFixtures } from '../src/lib/reservations/mock-data';
import { returnSummaries } from '../src/lib/returns/mock-data';
import { rentalTransactions as transactionFixtures } from '../src/lib/transactions/mock-data';

if (!process.env.SEED_ADMIN_PASSWORD) throw new Error('SEED_ADMIN_PASSWORD is not set');

const ids = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row.id]));

await db.transaction(async (tx) => {
	const categoryNames = [...new Set(inventoryProducts.map((product) => product.category))];
	const insertedCategories = await tx
		.insert(categories)
		.values(categoryNames.map((name) => ({ name })))
		.returning();
	const categoryIds = new Map(insertedCategories.map((row) => [row.name, row.id]));

	const customerRows = await tx
		.insert(customers)
		.values(
			customerFixtures.map((item) => ({
				code: item.code,
				name: item.name,
				phone: item.phone,
				email: item.email,
				address: item.address,
				identityNumber: item.identityNumber,
				emergencyContact: item.emergencyContact,
				status: item.status,
				notes: item.notes
			}))
		)
		.returning();
	const customerIds = new Map(customerFixtures.map((item, i) => [item.id, customerRows[i].id]));

	const productIds = new Map<string, string>();
	const variantIds = new Map<string, string>();
	for (const fixture of inventoryProducts) {
		const [product] = await tx
			.insert(products)
			.values({
				categoryId: categoryIds.get(fixture.category)!,
				name: fixture.name,
				sku: fixture.sku,
				brand: fixture.brand,
				description: fixture.description,
				icon: fixture.icon,
				trackingMode: fixture.trackingMode
			})
			.returning();
		productIds.set(fixture.id, product.id);
		const variantRows = await tx
			.insert(productVariants)
			.values(
				fixture.variants.map((variant) => ({
					productId: product.id,
					sku: variant.sku,
					name: variant.name,
					packagePrice: variant.packagePrice,
					extraDailyPrice: variant.extraDailyPrice
				}))
			)
			.returning();
		fixture.variants.forEach((variant, i) => variantIds.set(variant.id, variantRows[i].id));
		if (fixture.trackingMode === 'quantity') {
			await tx.insert(inventoryMovements).values(
				fixture.variants.map((variant) => ({
					variantId: variantIds.get(variant.id)!,
					quantity: variant.stock,
					type: 'seed',
					reason: 'Stok awal'
				}))
			);
		}
	}

	const unitRows = await tx
		.insert(inventoryUnits)
		.values(
			unitFixtures.map((unit) => ({
				variantId: variantIds.get(unit.variantId)!,
				code: unit.code,
				condition: unit.condition,
				location: unit.location
			}))
		)
		.returning();
	const unitIds = new Map(unitFixtures.map((item, i) => [item.code, unitRows[i].id]));

	const reservationIds = new Map<string, string>();
	for (const fixture of reservationFixtures) {
		const [reservation] = await tx
			.insert(reservations)
			.values({
				code: fixture.code,
				customerId: customerIds.get(fixture.customerId)!,
				startDate: fixture.startDate,
				returnDate: fixture.returnDate,
				pickupTime: fixture.pickupTime,
				status: fixture.status,
				deposit: fixture.deposit,
				notes: fixture.notes
			})
			.returning();
		reservationIds.set(fixture.id, reservation.id);
		await tx.insert(reservationItems).values(
			fixture.items.map((item) => ({
				reservationId: reservation.id,
				variantId: variantIds.get(item.variantId)!,
				quantity: item.quantity,
				productName: item.productName,
				variantName: item.variantName,
				packagePrice: item.packagePrice,
				extraDailyPrice: item.extraDailyPrice
			}))
		);
	}

	const transactionIds = new Map<string, string>();
	const transactionItemIds = new Map<string, string>();
	for (const fixture of transactionFixtures) {
		const [transaction] = await tx
			.insert(rentalTransactions)
			.values({
				code: fixture.code,
				customerId: customerIds.get(fixture.customerId)!,
				startDate: fixture.startDate,
				returnDate: fixture.returnDate,
				status: fixture.status === 'Terlambat' ? 'Sedang disewa' : fixture.status,
				paymentMethod: fixture.paymentMethod,
				discount: fixture.discount,
				deposit: fixture.deposit,
				notes: fixture.notes ?? '',
				completedAt: fixture.status === 'Selesai' ? new Date('2026-11-16T10:42:00Z') : null
			})
			.returning();
		transactionIds.set(fixture.id, transaction.id);
		for (const item of fixture.items) {
			const [row] = await tx
				.insert(rentalItems)
				.values({
					transactionId: transaction.id,
					variantId: variantIds.get(item.variantId)!,
					productName: item.productName,
					variantName: item.variantName,
					quantity: item.quantity,
					packagePrice: item.packagePrice,
					extraDailyPrice: item.extraDailyPrice
				})
				.returning();
			transactionItemIds.set(item.id, row.id);
			for (const code of item.unitCodes) {
				const unitId = unitIds.get(code);
				if (unitId) await tx.insert(rentalItemUnits).values({ rentalItemId: row.id, unitId });
			}
		}
		if (fixture.paid > 0) {
			await tx.insert(payments).values({
				transactionId: transaction.id,
				amount: fixture.paid,
				method: fixture.paymentMethod,
				kind: 'rental',
				note: 'Pembayaran awal seed'
			});
		}
	}

	const returnIds = new Map<string, string>();
	for (const fixture of returnSummaries) {
		const [row] = await tx
			.insert(returns)
			.values({
				transactionId: transactionIds.get(fixture.transactionId)!,
				status: fixture.status === 'Selesai' ? 'Selesai' : 'Menunggu',
				actualReturnDate: fixture.actualReturnDate,
				completedAt: fixture.status === 'Selesai' ? new Date('2026-11-16T10:42:00Z') : null
			})
			.returning();
		returnIds.set(fixture.transactionId, row.id);
	}

	for (const fixture of maintenanceFixtures) {
		const productFixture = inventoryProducts.find((item) => item.id === fixture.productId)!;
		const variantFixture = productFixture.variants.find(
			(item) => item.name === fixture.variantName || productFixture.variants.length === 1
		)!;
		await tx.insert(maintenanceRecords).values({
			unitId: unitIds.get(fixture.unitCode),
			variantId: variantIds.get(variantFixture.id)!,
			status: fixture.status,
			damageLevel: fixture.damageLevel,
			issue: fixture.issue,
			source: fixture.source,
			location: fixture.location,
			assignee: fixture.assignee,
			estimatedCost: fixture.estimatedCost,
			actualCost: fixture.actualCost,
			actions: fixture.actions,
			notes: fixture.notes,
			startedAt: fixture.startedAt ? new Date('2026-11-18T02:00:00Z') : null,
			completedAt: fixture.completedAt ? new Date('2026-11-12T07:10:00Z') : null
		});
	}
});

const auth = betterAuth({
	baseURL: process.env.ORIGIN,
	secret: process.env.BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'pg' }),
	emailAndPassword: { enabled: true }
});
const existing = await auth.api.getSession({ headers: new Headers() }).catch(() => null);
void existing;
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
