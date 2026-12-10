import assert from 'node:assert/strict';
import { client, db } from '../db';
import { inventoryMovements, maintenanceRecords, payments } from '../db/schema';
import { eq, sql } from 'drizzle-orm';
import { createCustomer } from './customers';
import { archiveProduct, createProduct, getProduct } from './inventory';
import {
	assignUnits,
	createTransaction,
	getTransaction,
	transitionTransaction
} from './transactions';
import { finalizeReturn, getReturn, saveInspections } from './returns';

const suffix = crypto.randomUUID().slice(0, 8);
const customer = await createCustomer(
	{
		name: 'Penyewa Return',
		phone: '081234567892',
		email: '',
		address: 'Yogyakarta',
		identityNumber: `RET-${suffix}`,
		emergencyContact: '',
		status: 'Aktif',
		notes: ''
	},
	null
);
const quantityProduct = await createProduct(
	{
		name: 'Barang Return Jumlah',
		sku: `RQ-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'quantity',
		variants: [
			{
				name: 'Standar',
				sku: `RQ-${suffix}-S`,
				packagePrice: 100_000,
				extraDailyPrice: 10_000,
				stock: 2,
				lowStockThreshold: 0
			}
		],
		units: []
	},
	null
);
const unitProduct = await createProduct(
	{
		name: 'Barang Return Unit',
		sku: `RU-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'unit',
		variants: [
			{
				name: 'Standar',
				sku: `RU-${suffix}-S`,
				packagePrice: 100_000,
				extraDailyPrice: 10_000,
				stock: 0,
				lowStockThreshold: 0
			}
		],
		units: [{ code: `RET-UNIT-${suffix}`, condition: 'Baik', location: 'Rak' }]
	},
	null
);
const quantityVariant = (await getProduct(quantityProduct.id))!.variants[0];
const unitView = (await getProduct(unitProduct.id))!;
const unitVariant = unitView.variants[0];
const unit = unitView.units[0];
const transactionRow = await createTransaction(
	{
		customerId: customer.id,
		startDate: '2020-01-01',
		returnDate: '2020-01-03',
		discount: 0,
		deposit: 100_000,
		paymentMethod: 'Tunai',
		notes: '',
		items: [
			{ variantId: quantityVariant.id, quantity: 2 },
			{ variantId: unitVariant.id, quantity: 1 }
		]
	},
	null
);
await transitionTransaction(transactionRow.id, 'Siap diambil', null);
await assignUnits(transactionRow.id, [{ variantId: unitVariant.id, unitIds: [unit.id] }], null);
await transitionTransaction(transactionRow.id, 'Sedang disewa', null);
const transaction = (await getTransaction(transactionRow.id))!;
const quantityItem = transaction.items.find((item) => item.variantId === quantityVariant.id)!;
const unitItem = transaction.items.find((item) => item.variantId === unitVariant.id)!;

assert.deepEqual(
	(await getReturn(transaction.id))?.units.map(({ id }) => id),
	[unit.id]
);
const [good] = await saveInspections(
	{
		transactionId: transaction.id,
		rows: [
			{
				rentalItemId: quantityItem.id,
				condition: 'Rusak ringan',
				quantity: 1,
				damageFee: 0,
				lostFee: 0,
				notes: 'Tali penyekat lepas',
				inspected: true
			}
		]
	},
	null
);
await saveInspections(
	{
		transactionId: transaction.id,
		rows: [
			{
				rentalItemId: quantityItem.id,
				condition: 'Hilang',
				quantity: 1,
				damageFee: 0,
				lostFee: 80_000,
				notes: 'Tidak kembali',
				inspected: true
			},
			{
				rentalItemId: unitItem.id,
				unitId: unit.id,
				condition: 'Rusak ringan',
				quantity: 1,
				damageFee: 30_000,
				lostFee: 0,
				notes: 'Sobek',
				inspected: true
			}
		]
	},
	null
);
assert.equal((await getReturn(transaction.id))!.inspections.length, 3);
await assert.rejects(
	saveInspections(
		{
			transactionId: transaction.id,
			rows: [
				{
					rentalItemId: unitItem.id,
					unitId: unit.id,
					condition: 'Baik',
					quantity: 1,
					damageFee: 0,
					lostFee: 0,
					notes: '',
					inspected: true
				}
			]
		},
		null
	),
	/Unit sudah diperiksa/
);
await saveInspections(
	{
		transactionId: transaction.id,
		rows: [
			{
				id: good.id,
				rentalItemId: good.rentalItemId,
				condition: 'Rusak ringan',
				quantity: good.quantity,
				damageFee: good.damageFee,
				lostFee: good.lostFee,
				notes: 'Baik dan lengkap',
				inspected: true
			}
		]
	},
	null
);
assert.equal(
	(await getReturn(transaction.id))!.inspections.find((item) => item.id === good.id)?.notes,
	'Baik dan lengkap'
);

await assert.rejects(
	finalizeReturn(
		{
			transactionId: transaction.id,
			actualReturnDate: '2020-01-04',
			manualFee: 1,
			manualFeeReason: '',
			notes: ''
		},
		null
	)
);
assert.equal((await getReturn(transaction.id))!.status, 'Terlambat');
const result = await finalizeReturn(
	{
		transactionId: transaction.id,
		actualReturnDate: '2020-01-04',
		manualFee: 0,
		manualFeeReason: '',
		notes: 'Selesai'
	},
	null
);
assert.equal(result.financials.charges, 140_000);
assert.equal(result.financials.depositRefund, 0);
assert.equal(result.financials.additionalPayment, 140_000);
assert.equal((await getReturn(transaction.id))!.status, 'Selesai');
const [stock] = await db
	.select({ amount: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int` })
	.from(inventoryMovements)
	.where(eq(inventoryMovements.variantId, quantityVariant.id));
assert.equal(stock.amount, 0);
assert.equal(
	(await db.select().from(maintenanceRecords).where(eq(maintenanceRecords.unitId, unit.id))).length,
	1
);
assert.equal(
	(await db.select().from(payments).where(eq(payments.transactionId, transaction.id)))
		.filter((row) => row.kind === 'charge')
		.reduce((sum, row) => sum + row.amount, 0),
	140_000
);
await assert.rejects(
	finalizeReturn(
		{
			transactionId: transaction.id,
			actualReturnDate: '2020-01-04',
			manualFee: 0,
			manualFeeReason: '',
			notes: ''
		},
		null
	)
);
await assert.rejects(
	saveInspections(
		{
			transactionId: transaction.id,
			rows: [
				{
					rentalItemId: quantityItem.id,
					condition: 'Baik',
					quantity: 3,
					damageFee: 0,
					lostFee: 0,
					notes: '',
					inspected: true
				}
			]
		},
		null
	)
);

await archiveProduct(quantityProduct.id, null);
await archiveProduct(unitProduct.id, null);
console.log('returns-service: ok');
await client.end();
