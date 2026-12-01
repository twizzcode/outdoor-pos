import assert from 'node:assert/strict';
import { client } from '../db';
import { createCustomer, setCustomerStatus } from './customers';
import { archiveProduct, createProduct, getProduct } from './inventory';
import { createReservation } from './reservations';
import {
	assignUnits,
	convertReservation,
	createTransaction,
	getTransaction,
	listTransactions,
	recordPayment,
	transitionTransaction
} from './transactions';

const suffix = crypto.randomUUID().slice(0, 8);
const customer = await createCustomer(
	{
		name: 'Penyewa Transaksi',
		phone: '081234567891',
		email: '',
		address: 'Yogyakarta',
		identityNumber: `TRX-${suffix}`,
		emergencyContact: '',
		status: 'Aktif',
		notes: ''
	},
	null
);
const quantityProduct = await createProduct(
	{
		name: 'Barang Jumlah',
		sku: `Q-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'quantity',
		variants: [
			{
				name: 'Standar',
				sku: `Q-${suffix}-S`,
				packagePrice: 123_000,
				extraDailyPrice: 45_000,
				stock: 3,
				lowStockThreshold: 0
			}
		],
		units: []
	},
	null
);
const unitProduct = await createProduct(
	{
		name: 'Barang Unit',
		sku: `U-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'unit',
		variants: [
			{
				name: 'Standar',
				sku: `U-${suffix}-S`,
				packagePrice: 200_000,
				extraDailyPrice: 50_000,
				stock: 0,
				lowStockThreshold: 0
			}
		],
		units: [
			{ code: `UNIT-${suffix}-1`, condition: 'Baik', location: 'Rak' },
			{ code: `UNIT-${suffix}-2`, condition: 'Baik', location: 'Rak' }
		]
	},
	null
);
const quantityVariant = (await getProduct(quantityProduct.id))!.variants[0];
const unitView = (await getProduct(unitProduct.id))!;
const unitVariant = unitView.variants[0];
const unit = unitView.units[0];

const created = await createTransaction(
	{
		customerId: customer.id,
		startDate: '2027-02-01',
		returnDate: '2027-02-03',
		discount: 3_000,
		deposit: 100_000,
		paymentMethod: 'Tunai',
		notes: '',
		items: [{ variantId: quantityVariant.id, quantity: 1 }]
	},
	null
);
let transaction = await getTransaction(created.id);
assert.equal(transaction!.items[0].packagePrice, 123_000);
assert.equal(transaction!.deposit, 100_000);
await recordPayment(
	{ transactionId: created.id, amount: 120_000, method: 'Tunai', kind: 'rental' },
	null
);
await recordPayment(
	{ transactionId: created.id, amount: 100_000, method: 'Tunai', kind: 'deposit' },
	null
);
transaction = await getTransaction(created.id);
assert.equal(transaction!.paid, 120_000);
assert.equal(transaction!.paymentStatus, 'Lunas');

const reservation = await createReservation(
	{
		customerId: customer.id,
		startDate: '2027-03-01',
		returnDate: '2027-03-03',
		pickupTime: '08:00',
		status: 'Siap diambil',
		deposit: 50_000,
		notes: '',
		items: [{ variantId: quantityVariant.id, quantity: 1 }]
	},
	null
);
const converted = await convertReservation(reservation.id, null);
assert.equal((await getTransaction(converted.id))!.items.length, 1);
await assert.rejects(convertReservation(reservation.id, null));

const first = await createTransaction(
	{
		customerId: customer.id,
		startDate: '2027-04-01',
		returnDate: '2027-04-03',
		discount: 0,
		deposit: 0,
		paymentMethod: '-',
		notes: '',
		items: [{ variantId: unitVariant.id, quantity: 1 }]
	},
	null
);
await transitionTransaction(first.id, 'Siap diambil', null);
await assignUnits(first.id, [{ variantId: unitVariant.id, unitIds: [unit.id] }], null);
const overlapping = await createTransaction(
	{
		customerId: customer.id,
		startDate: '2027-04-03',
		returnDate: '2027-04-05',
		discount: 0,
		deposit: 0,
		paymentMethod: '-',
		notes: '',
		items: [{ variantId: unitVariant.id, quantity: 1 }]
	},
	null
);
await transitionTransaction(overlapping.id, 'Siap diambil', null);
await assert.rejects(
	assignUnits(overlapping.id, [{ variantId: unitVariant.id, unitIds: [unit.id] }], null)
);
const disjoint = await createTransaction(
	{
		customerId: customer.id,
		startDate: '2027-04-04',
		returnDate: '2027-04-06',
		discount: 0,
		deposit: 0,
		paymentMethod: '-',
		notes: '',
		items: [{ variantId: unitVariant.id, quantity: 1 }]
	},
	null
);
await transitionTransaction(disjoint.id, 'Siap diambil', null);
await assignUnits(disjoint.id, [{ variantId: unitVariant.id, unitIds: [unit.id] }], null);

await transitionTransaction(first.id, 'Sedang disewa', null);
await assert.rejects(
	transitionTransaction(disjoint.id, 'Sedang disewa', null),
	/Unit tidak tersedia/
);

const transactionCount = (await listTransactions()).length;
await assert.rejects(
	createTransaction(
		{
			customerId: customer.id,
			startDate: '2027-07-01',
			returnDate: '2027-07-03',
			discount: 0,
			deposit: 0,
			paymentMethod: 'Tunai',
			notes: '',
			items: [{ variantId: quantityVariant.id, quantity: 1 }]
		},
		null,
		1.5
	),
	/Jumlah pembayaran/
);
assert.equal((await listTransactions()).length, transactionCount);
await assert.rejects(
	createTransaction(
		{
			customerId: customer.id,
			startDate: '2027-04-10',
			returnDate: '2027-04-12',
			discount: 0,
			deposit: 0,
			paymentMethod: '-',
			notes: '',
			items: [
				{ variantId: quantityVariant.id, quantity: 1 },
				{ variantId: crypto.randomUUID(), quantity: 1 }
			]
		},
		null
	)
);
assert.equal((await listTransactions()).length, transactionCount);

await setCustomerStatus(customer.id, 'Diblokir', null);
await assert.rejects(
	createTransaction(
		{
			customerId: customer.id,
			startDate: '2027-05-01',
			returnDate: '2027-05-03',
			discount: 0,
			deposit: 0,
			paymentMethod: '-',
			notes: '',
			items: [{ variantId: quantityVariant.id, quantity: 1 }]
		},
		null
	)
);
await assert.rejects(
	createTransaction(
		{
			customerId: crypto.randomUUID(),
			startDate: 'bad',
			returnDate: '2027-05-03',
			discount: 0,
			deposit: 0,
			paymentMethod: '-',
			notes: '',
			items: []
		},
		null
	)
);

await transitionTransaction(converted.id, 'Sedang disewa', null);
await assert.rejects(transitionTransaction(converted.id, 'Selesai', null), /Perubahan status/);

await archiveProduct(quantityProduct.id, null);
await archiveProduct(unitProduct.id, null);
console.log('transactions-service: ok');
await client.end();
