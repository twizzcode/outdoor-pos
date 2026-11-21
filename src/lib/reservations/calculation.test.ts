import { strict as assert } from 'node:assert';
import { availableQuantity, dateRange, rangesOverlap, reservedQuantity } from './calculation';
import { reservations } from './mock-data';
import { inventoryProducts } from '#lib/inventory/mock-data';
import { rentalTransactions } from '#lib/transactions/mock-data';

assert.equal(rangesOverlap('2026-11-20', '2026-11-22', '2026-11-22', '2026-11-24'), true);
assert.equal(rangesOverlap('2026-11-20', '2026-11-21', '2026-11-22', '2026-11-24'), false);
assert.deepEqual(dateRange('2026-11-20', '2026-11-22'), ['2026-11-20', '2026-11-21', '2026-11-22']);
assert.equal(
	reservedQuantity('1-a', '2026-11-25', '2026-11-27', reservations, rentalTransactions),
	3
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
				items: [
					{
						variantId: 'synthetic',
						quantity: 2
					}
				]
			}
		]
	),
	2
);
assert.equal(
	availableQuantity(
		'1-a',
		'2026-11-25',
		'2026-11-27',
		reservations,
		rentalTransactions,
		inventoryProducts
	),
	9
);
assert.equal(
	availableQuantity(
		'missing',
		'2026-11-20',
		'2026-11-22',
		reservations,
		rentalTransactions,
		inventoryProducts
	),
	0
);

console.log('reservation-calculation: ok');
