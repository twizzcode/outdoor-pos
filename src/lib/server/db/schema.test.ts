import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { client, db } from './index';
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
	returnInspections,
	returns
} from './schema';

const tables = [
	categories,
	products,
	productVariants,
	inventoryUnits,
	inventoryMovements,
	customers,
	reservations,
	reservationItems,
	rentalTransactions,
	rentalItems,
	rentalItemUnits,
	payments,
	returns,
	returnInspections,
	maintenanceRecords
];
assert.equal(tables.length, 15);

const suffix = crypto.randomUUID().slice(0, 8);
const [category] = await db
	.insert(categories)
	.values({ name: `Schema Test ${suffix}` })
	.returning();
assert.ok(category);

const [product] = await db
	.insert(products)
	.values({
		categoryId: category.id,
		name: 'Schema product',
		sku: `TEST-${suffix}`,
		trackingMode: 'quantity',
		icon: 'box'
	})
	.returning();

const [variant] = await db
	.insert(productVariants)
	.values({
		productId: product.id,
		sku: `TEST-${suffix}-V`,
		name: 'Standar',
		packagePrice: 10_000,
		extraDailyPrice: 2_000
	})
	.returning();

await assert.rejects(
	db.insert(productVariants).values({
		productId: product.id,
		sku: variant.sku,
		name: 'Duplikat',
		packagePrice: 1,
		extraDailyPrice: 1
	})
);
await assert.rejects(
	db.insert(productVariants).values({
		productId: product.id,
		sku: `NEG-${suffix}`,
		name: 'Negatif',
		packagePrice: -1,
		extraDailyPrice: 0
	})
);
await assert.rejects(db.delete(categories).where(eq(categories.id, category.id)));

await assert.rejects(
	db.transaction(async (tx) => {
		await tx.insert(customers).values({
			code: `ROLL-${suffix}`,
			name: 'Rollback',
			phone: '0800000000',
			address: 'Test',
			status: 'Aktif'
		});
		throw new Error('rollback');
	})
);
const rolledBack = await db
	.select()
	.from(customers)
	.where(eq(customers.code, `ROLL-${suffix}`));
assert.equal(rolledBack.length, 0);

await db.delete(products).where(eq(products.id, product.id));
await db.delete(categories).where(eq(categories.id, category.id));

console.log('schema: ok');
await client.end();
