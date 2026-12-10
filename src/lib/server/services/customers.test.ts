import assert from 'node:assert/strict';
import { client, db } from '../db';
import { payments, productVariants, rentalItems, rentalTransactions } from '../db/schema';
import {
	createCustomer,
	getCustomer,
	getCustomerMetrics,
	getCustomerTransactions,
	setCustomerStatus,
	updateCustomer
} from './customers';

const suffix = crypto.randomUUID().slice(0, 8);
const input = {
	name: 'Pelanggan Test',
	phone: '+62 812-3456-7890',
	email: '',
	address: 'Yogyakarta',
	identityNumber: `ID-${suffix}`,
	emergencyContact: '',
	status: 'Aktif' as const,
	notes: ''
};
const created = await createCustomer(input, null);
assert.match(created.code, /^CUS-/);
assert.equal((await getCustomer(created.id))?.name, input.name);
await assert.rejects(createCustomer({ ...input, name: 'Duplikat' }, null), {
	message: 'Nomor identitas sudah digunakan',
	status: 409
});
await assert.rejects(createCustomer({ ...input, identityNumber: '', phone: '' }, null));
await assert.rejects(createCustomer({ ...input, name: null! }, null), /Data pelanggan tidak valid/);
await assert.rejects(
	setCustomerStatus(created.id, 'Invalid' as never, null),
	/Status pelanggan tidak valid/
);
await updateCustomer(created.id, { ...input, name: 'Pelanggan Edit', identityNumber: '' }, null);
assert.equal((await getCustomer(created.id))?.identityNumber, '');
await setCustomerStatus(created.id, 'Diblokir', null);
assert.equal((await getCustomer(created.id))?.status, 'Diblokir');
await setCustomerStatus(created.id, 'Aktif', null);
await assert.rejects(updateCustomer(crypto.randomUUID(), input, null));

const [variant] = await db.select().from(productVariants).limit(1);
const transactions = await db
	.insert(rentalTransactions)
	.values([
		{
			code: `RNT-METRIC-${suffix}`,
			customerId: created.id,
			startDate: '2026-11-01',
			returnDate: '2026-11-03',
			status: 'Selesai',
			deposit: 500_000
		},
		{
			code: `RNT-CANCEL-${suffix}`,
			customerId: created.id,
			startDate: '2026-11-01',
			returnDate: '2026-11-03',
			status: 'Dibatalkan'
		},
		{
			code: `RNT-LATE-${suffix}`,
			customerId: created.id,
			startDate: '2020-01-01',
			returnDate: '2020-01-03',
			status: 'Sedang disewa'
		}
	])
	.returning();
await db.insert(rentalItems).values(
	transactions.map((transaction, index) => ({
		transactionId: transaction.id,
		variantId: variant.id,
		productName: 'Produk metrik',
		variantName: 'Standar',
		quantity: 1,
		packagePrice: index === 0 ? 100_000 : index === 1 ? 900_000 : 10_000,
		extraDailyPrice: 0
	}))
);
await db.insert(payments).values({
	transactionId: transactions[0].id,
	amount: 500_000,
	method: 'Tunai',
	kind: 'deposit'
});
const history = await getCustomerTransactions(created.id);
assert.equal(history.find(({ id }) => id === transactions[0].id)?.paymentStatus, 'Belum dibayar');
assert.deepEqual(await getCustomerMetrics(created.id), {
	totalTransactions: 2,
	activeRentals: 1,
	totalSpent: 110_000,
	lateRentals: 1
});

console.log('customers-service: ok');
await client.end();
