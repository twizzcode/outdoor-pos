import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import { client, db } from '../db';
import { inventoryMovements, inventoryUnits, maintenanceRecords } from '../db/schema';
import { archiveProduct, createProduct, getProduct } from './inventory';
import { getMaintenance, transitionMaintenance, updateMaintenance } from './maintenance';

const suffix = crypto.randomUUID().slice(0, 8);
const quantityProduct = await createProduct(
	{
		name: 'Maintenance Jumlah',
		sku: `MQ-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'quantity',
		variants: [
			{
				name: 'Standar',
				sku: `MQ-${suffix}-S`,
				packagePrice: 1,
				extraDailyPrice: 1,
				stock: 1,
				lowStockThreshold: 0
			}
		],
		units: []
	},
	null
);
const unitProduct = await createProduct(
	{
		name: 'Maintenance Unit',
		sku: `MU-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'unit',
		variants: [
			{
				name: 'Standar',
				sku: `MU-${suffix}-S`,
				packagePrice: 1,
				extraDailyPrice: 1,
				stock: 0,
				lowStockThreshold: 0
			}
		],
		units: [{ code: `MAINT-${suffix}`, condition: 'Perlu pemeriksaan', location: 'QC' }]
	},
	null
);
const quantityVariant = (await getProduct(quantityProduct.id))!.variants[0];
const unitView = (await getProduct(unitProduct.id))!;
const unitVariant = unitView.variants[0];
const unit = unitView.units[0];
const [quantityRecord, unitRecord, irreparableRecord] = await db
	.insert(maintenanceRecords)
	.values([
		{
			variantId: quantityVariant.id,
			quantity: 1,
			damageLevel: 'Ringan',
			issue: 'Jahit',
			source: 'Tes',
			location: 'QC'
		},
		{
			variantId: unitVariant.id,
			unitId: unit.id,
			quantity: 1,
			damageLevel: 'Sedang',
			issue: 'Perbaiki',
			source: 'Tes',
			location: 'QC'
		},
		{
			variantId: unitVariant.id,
			unitId: unit.id,
			quantity: 1,
			damageLevel: 'Berat',
			issue: 'Patah',
			source: 'Tes',
			location: 'QC'
		}
	])
	.returning();

await assert.rejects(
	updateMaintenance(
		{
			id: quantityRecord.id,
			issue: 'Jahit',
			location: 'QC',
			assignee: 'Teknisi',
			estimatedCost: -1,
			actualCost: 0,
			actions: '',
			notes: ''
		},
		null
	)
);
await assert.rejects(transitionMaintenance(crypto.randomUUID(), 'Sedang dikerjakan', null));
await assert.rejects(transitionMaintenance(quantityRecord.id, 'Selesai', null));
await updateMaintenance(
	{
		id: quantityRecord.id,
		issue: 'Jahit',
		location: 'Gudang',
		assignee: 'Teknisi',
		estimatedCost: 10_000,
		actualCost: 8_000,
		actions: 'Dijahit',
		notes: ''
	},
	null
);
await transitionMaintenance(quantityRecord.id, 'Sedang dikerjakan', null);
await transitionMaintenance(quantityRecord.id, 'Selesai', null);
const [quantityStock] = await db
	.select({ amount: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int` })
	.from(inventoryMovements)
	.where(eq(inventoryMovements.variantId, quantityVariant.id));
assert.equal(quantityStock.amount, 2);
await assert.rejects(transitionMaintenance(quantityRecord.id, 'Selesai', null));
const [quantityStockReplay] = await db
	.select({ amount: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int` })
	.from(inventoryMovements)
	.where(eq(inventoryMovements.variantId, quantityVariant.id));
assert.equal(quantityStockReplay.amount, 2);

await updateMaintenance(
	{
		id: unitRecord.id,
		issue: 'Perbaiki',
		location: 'Gudang',
		assignee: 'Teknisi',
		estimatedCost: 10_000,
		actualCost: 9_000,
		actions: 'Selesai',
		notes: ''
	},
	null
);
await transitionMaintenance(unitRecord.id, 'Sedang dikerjakan', null);
await transitionMaintenance(unitRecord.id, 'Selesai', null);
assert.equal(
	(await db.select().from(inventoryUnits).where(eq(inventoryUnits.id, unit.id)))[0].condition,
	'Baik'
);

await updateMaintenance(
	{
		id: irreparableRecord.id,
		issue: 'Patah',
		location: 'Gudang rusak',
		assignee: 'Teknisi',
		estimatedCost: 0,
		actualCost: 0,
		actions: 'Diperiksa',
		notes: ''
	},
	null
);
await transitionMaintenance(irreparableRecord.id, 'Tidak dapat diperbaiki', null);
assert.notEqual(
	(await db.select().from(inventoryUnits).where(eq(inventoryUnits.id, unit.id)))[0].condition,
	'Baik'
);
assert.equal((await getMaintenance(irreparableRecord.id))?.status, 'Tidak dapat diperbaiki');

await archiveProduct(quantityProduct.id, null);
await archiveProduct(unitProduct.id, null);
console.log('maintenance-service: ok');
await client.end();
