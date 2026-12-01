import assert from 'node:assert/strict';
import { client } from '../db';
import {
	adjustStock,
	archiveProduct,
	createProduct,
	getProduct,
	updateProduct,
	updateUnit
} from './inventory';

const suffix = crypto.randomUUID().slice(0, 8);
const created = await createProduct(
	{
		name: 'Produk Test',
		sku: `PT-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'quantity',
		variants: [
			{
				name: 'Standar',
				sku: `PT-${suffix}-S`,
				packagePrice: 10000,
				extraDailyPrice: 2000,
				stock: 3,
				lowStockThreshold: 1
			}
		],
		units: []
	},
	null
);
let product = await getProduct(created.id);
assert.equal(product?.variants[0].stock, 3);
assert.equal(product?.variants[0].available, 3);

await adjustStock(
	{ variantId: product!.variants[0].id, type: 'remove', amount: 2, reason: 'Tes' },
	null
);
product = await getProduct(created.id);
assert.equal(product?.variants[0].stock, 1);
assert.equal(product?.status, 'Stok rendah');
await assert.rejects(
	adjustStock(
		{ variantId: product!.variants[0].id, type: 'remove', amount: 2, reason: 'Tes' },
		null
	)
);

await updateProduct(
	created.id,
	{
		name: 'Produk Test Edit',
		category: 'Test',
		brand: '',
		description: '',
		variants: [
			{
				id: product!.variants[0].id,
				name: 'Standar',
				sku: `PT-${suffix}-S`,
				packagePrice: 12000,
				extraDailyPrice: 3000,
				lowStockThreshold: 1
			}
		]
	},
	null
);
assert.equal((await getProduct(created.id))?.name, 'Produk Test Edit');
await archiveProduct(created.id, null);
assert.equal(await getProduct(created.id), undefined);

const unitProduct = await createProduct(
	{
		name: 'Unit Test',
		sku: `UT-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'unit',
		variants: [
			{
				name: 'Standar',
				sku: `UT-${suffix}-S`,
				packagePrice: 10000,
				extraDailyPrice: 2000,
				stock: 0,
				lowStockThreshold: 1
			}
		],
		units: [{ code: `UNIT-${suffix}`, condition: 'Baik', location: 'Rak' }]
	},
	null
);
let unit = (await getProduct(unitProduct.id))!.units[0];
await updateUnit({ id: unit.id, condition: 'Perlu pemeriksaan', location: 'QC' }, null);
unit = (await getProduct(unitProduct.id))!.units[0];
assert.equal(unit.condition, 'Perlu pemeriksaan');
await archiveProduct(unitProduct.id, null);

await assert.rejects(
	createProduct(
		{
			name: 'Duplikat',
			sku: `D-${suffix}`,
			category: 'Test',
			brand: '',
			description: '',
			icon: 'box',
			trackingMode: 'quantity',
			variants: [
				{
					name: 'A',
					sku: `SAME-${suffix}`,
					packagePrice: 1,
					extraDailyPrice: 1,
					stock: 1,
					lowStockThreshold: 0
				},
				{
					name: 'B',
					sku: `SAME-${suffix}`,
					packagePrice: 1,
					extraDailyPrice: 1,
					stock: 1,
					lowStockThreshold: 0
				}
			],
			units: []
		},
		null
	)
);

console.log('inventory: ok');
await client.end();
