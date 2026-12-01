import { strict as assert } from 'node:assert';
import { availableQuantity, dateRange, rangesOverlap, reservedQuantity } from './calculation';
import type { Reservation } from './types';
import type { InventoryProduct } from '#lib/inventory/types';
import type { AvailabilityTransaction } from './calculation';

const reservations: Reservation[] = [
	{
		id: 'res-local',
		code: 'RSV-LOCAL',
		customerId: 'customer-local',
		customerName: 'Penyewa Lokal',
		customerPhone: '0800000000',
		startDate: '2026-11-25',
		returnDate: '2026-11-29',
		pickupTime: '08:00',
		status: 'Dikonfirmasi',
		deposit: 0,
		createdAt: '',
		notes: '',
		items: [
			{
				id: 'item-local',
				productId: 'product-local',
				productName: 'Barang Lokal',
				variantId: '1-a',
				variantName: 'Standar',
				quantity: 2,
				packagePrice: 100_000,
				extraDailyPrice: 10_000,
				unitCodes: []
			}
		]
	}
];
const transactions: AvailabilityTransaction[] = [
	{
		startDate: '2026-11-24',
		returnDate: '2026-11-26',
		status: 'Sedang disewa',
		items: [{ variantId: '1-a', quantity: 1 }]
	}
];
const products: InventoryProduct[] = [
	{
		id: 'product-local',
		name: 'Barang Lokal',
		sku: 'LOCAL',
		category: 'Lokal',
		trackingMode: 'quantity',
		status: 'Tersedia',
		icon: 'box',
		variants: [
			{
				id: '1-a',
				sku: 'LOCAL-A',
				name: 'Standar',
				packagePrice: 100_000,
				extraDailyPrice: 10_000,
				stock: 10,
				available: 10
			}
		]
	}
];

assert.equal(rangesOverlap('2026-11-20', '2026-11-22', '2026-11-22', '2026-11-24'), true);
assert.equal(rangesOverlap('2026-11-20', '2026-11-21', '2026-11-22', '2026-11-24'), false);
assert.deepEqual(dateRange('2026-11-20', '2026-11-22'), ['2026-11-20', '2026-11-21', '2026-11-22']);
assert.equal(reservedQuantity('1-a', '2026-11-25', '2026-11-27', reservations, transactions), 3);
assert.equal(
	reservedQuantity('1-a', '2026-11-25', '2026-11-27', reservations, transactions, 'res-local'),
	1
);
assert.equal(
	reservedQuantity(
		'synthetic',
		'2026-11-25',
		'2026-11-27',
		[],
		[
			{
				startDate: '2026-11-25',
				returnDate: '2026-11-27',
				status: 'Sedang disewa',
				items: [{ variantId: 'synthetic', quantity: 2 }]
			}
		]
	),
	2
);
assert.equal(
	availableQuantity('1-a', '2026-11-25', '2026-11-27', reservations, transactions, products),
	7
);
assert.equal(
	availableQuantity('missing', '2026-11-20', '2026-11-22', reservations, transactions, products),
	0
);

console.log('reservation-calculation: ok');
