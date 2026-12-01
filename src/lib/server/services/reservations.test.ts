import assert from 'node:assert/strict';
import { client } from '../db';
import { createCustomer, setCustomerStatus } from './customers';
import { archiveProduct, createProduct, getProduct } from './inventory';
import {
	createReservation,
	getAvailability,
	getReservation,
	transitionReservation,
	updateReservation
} from './reservations';

const suffix = crypto.randomUUID().slice(0, 8);
const customer = await makeCustomer('');
const otherCustomer = await makeCustomer('-B');
async function makeCustomer(tag: string) {
	return createCustomer(
		{
			name: 'Pelanggan Reservasi',
			phone: '081234567890',
			email: '',
			address: 'Yogyakarta',
			identityNumber: `RES-${suffix}${tag}`,
			emergencyContact: '',
			status: 'Aktif',
			notes: ''
		},
		null
	);
}
const product = await createProduct(
	{
		name: 'Produk Reservasi',
		sku: `RES-${suffix}`,
		category: 'Test',
		brand: '',
		description: '',
		icon: 'box',
		trackingMode: 'quantity',
		variants: [
			{
				name: 'Satu',
				sku: `RES-${suffix}-1`,
				packagePrice: 100_000,
				extraDailyPrice: 20_000,
				stock: 1,
				lowStockThreshold: 0
			}
		],
		units: []
	},
	null
);
const variant = (await getProduct(product.id))!.variants[0].id;
const base = {
	customerId: customer.id,
	startDate: '2026-12-01',
	returnDate: '2026-12-03',
	pickupTime: '08:00',
	status: 'Draft' as const,
	deposit: 50_000,
	notes: '',
	items: [{ variantId: variant, quantity: 1 }]
};

assert.deepEqual(await getAvailability([variant], base.startDate, base.returnDate), [
	{ variantId: variant, available: 1 }
]);
const results = await Promise.allSettled([
	createReservation(base, null),
	createReservation({ ...base, customerId: otherCustomer.id }, null)
]);
assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
const created = (
	results.find((result) => result.status === 'fulfilled') as PromiseFulfilledResult<{
		id: string;
	}>
).value;
assert.equal((await getAvailability([variant], '2026-12-03', '2026-12-05'))[0].available, 0);
assert.equal((await getAvailability([variant], '2026-12-04', '2026-12-05'))[0].available, 1);
assert.equal(
	(await getAvailability([variant], base.startDate, base.returnDate, created.id))[0].available,
	1
);

await updateReservation(created.id, { ...base, returnDate: '2026-12-04' }, null);
assert.equal((await getReservation(created.id))?.returnDate, '2026-12-04');
await transitionReservation(created.id, 'Dikonfirmasi', null);
assert.equal((await getReservation(created.id))?.status, 'Dikonfirmasi');
await transitionReservation(created.id, 'Siap diambil', null);
await assert.rejects(transitionReservation(created.id, 'Dikonversi', null), /Perubahan status/);
await assert.rejects(
	updateReservation(created.id, { ...base, status: 'Dikonversi' as never }, null),
	/Status reservasi/
);
await transitionReservation(created.id, 'Dibatalkan', null);
assert.equal((await getAvailability([variant], base.startDate, base.returnDate))[0].available, 1);
await assert.rejects(updateReservation(created.id, base, null));
await assert.rejects(
	createReservation({ ...base, startDate: '2026-12-05', returnDate: 'bad' }, null)
);
await assert.rejects(
	createReservation({ ...base, items: [{ variantId: crypto.randomUUID(), quantity: 1 }] }, null)
);
await setCustomerStatus(customer.id, 'Diblokir', null);
await assert.rejects(
	createReservation({ ...base, startDate: '2027-01-01', returnDate: '2027-01-03' }, null)
);

await archiveProduct(product.id, null);
console.log('reservations-service: ok');
await client.end();
