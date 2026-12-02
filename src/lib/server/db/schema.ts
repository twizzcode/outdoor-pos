import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	index,
	integer,
	pgTable,
	text,
	time,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core';
import { user } from './auth.schema';

const id = () => uuid('id').defaultRandom().primaryKey();
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
	timestamp('updated_at', { withTimezone: true })
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull();

export const categories = pgTable('categories', {
	id: id(),
	name: text('name').notNull().unique(),
	createdAt: createdAt(),
	updatedAt: updatedAt()
});

export const products = pgTable(
	'products',
	{
		id: id(),
		categoryId: uuid('category_id')
			.notNull()
			.references(() => categories.id),
		name: text('name').notNull(),
		sku: text('sku').notNull().unique(),
		brand: text('brand'),
		description: text('description'),
		icon: text('icon').notNull().default('box'),
		photoKey: text('photo_key'),
		trackingMode: text('tracking_mode').notNull(),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('products_category_idx').on(t.categoryId),
		check('products_tracking_mode_check', sql`${t.trackingMode} in ('quantity', 'unit')`)
	]
);

export const productVariants = pgTable(
	'product_variants',
	{
		id: id(),
		productId: uuid('product_id')
			.notNull()
			.references(() => products.id, { onDelete: 'cascade' }),
		sku: text('sku').notNull().unique(),
		name: text('name').notNull(),
		packagePrice: integer('package_price').notNull(),
		extraDailyPrice: integer('extra_daily_price').notNull(),
		lowStockThreshold: integer('low_stock_threshold').notNull().default(2),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('product_variants_product_idx').on(t.productId),
		check('product_variants_package_price_check', sql`${t.packagePrice} >= 0`),
		check('product_variants_extra_price_check', sql`${t.extraDailyPrice} >= 0`),
		check('product_variants_threshold_check', sql`${t.lowStockThreshold} >= 0`)
	]
);

export const inventoryUnits = pgTable(
	'inventory_units',
	{
		id: id(),
		variantId: uuid('variant_id')
			.notNull()
			.references(() => productVariants.id),
		code: text('code').notNull().unique(),
		condition: text('condition').notNull().default('Baik'),
		location: text('location').notNull(),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('inventory_units_variant_idx').on(t.variantId),
		check(
			'inventory_units_condition_check',
			sql`${t.condition} in ('Baik', 'Perlu pemeriksaan', 'Rusak', 'Hilang')`
		)
	]
);

export const inventoryMovements = pgTable(
	'inventory_movements',
	{
		id: id(),
		variantId: uuid('variant_id')
			.notNull()
			.references(() => productVariants.id),
		unitId: uuid('unit_id').references(() => inventoryUnits.id),
		quantity: integer('quantity').notNull(),
		type: text('type').notNull(),
		reason: text('reason').notNull(),
		sourceType: text('source_type'),
		sourceId: text('source_id'),
		actorId: text('actor_id').references(() => user.id),
		createdAt: createdAt()
	},
	(t) => [
		index('inventory_movements_variant_idx').on(t.variantId),
		index('inventory_movements_created_idx').on(t.createdAt),
		check('inventory_movements_quantity_check', sql`${t.quantity} <> 0`)
	]
);

export const customers = pgTable(
	'customers',
	{
		id: id(),
		code: text('code').notNull().unique(),
		name: text('name').notNull(),
		phone: text('phone').notNull(),
		email: text('email'),
		address: text('address').notNull(),
		identityNumber: text('identity_number').unique(),
		emergencyContact: text('emergency_contact'),
		status: text('status').notNull().default('Aktif'),
		notes: text('notes').notNull().default(''),
		joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('customers_status_idx').on(t.status),
		check('customers_status_check', sql`${t.status} in ('Aktif', 'Diblokir')`)
	]
);

export const reservations = pgTable(
	'reservations',
	{
		id: id(),
		code: text('code').notNull().unique(),
		customerId: uuid('customer_id')
			.notNull()
			.references(() => customers.id),
		startDate: date('start_date', { mode: 'string' }).notNull(),
		returnDate: date('return_date', { mode: 'string' }).notNull(),
		pickupTime: time('pickup_time').notNull(),
		status: text('status').notNull().default('Draft'),
		deposit: integer('deposit').notNull().default(0),
		notes: text('notes').notNull().default(''),
		convertedTransactionId: uuid('converted_transaction_id'),
		createdBy: text('created_by').references(() => user.id),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('reservations_customer_idx').on(t.customerId),
		index('reservations_range_idx').on(t.startDate, t.returnDate),
		index('reservations_status_idx').on(t.status),
		check('reservations_dates_check', sql`${t.returnDate} >= ${t.startDate}`),
		check('reservations_deposit_check', sql`${t.deposit} >= 0`),
		check(
			'reservations_status_check',
			sql`${t.status} in ('Draft', 'Dikonfirmasi', 'Siap diambil', 'Dikonversi', 'Dibatalkan')`
		)
	]
);

export const reservationItems = pgTable(
	'reservation_items',
	{
		id: id(),
		reservationId: uuid('reservation_id')
			.notNull()
			.references(() => reservations.id, { onDelete: 'cascade' }),
		variantId: uuid('variant_id')
			.notNull()
			.references(() => productVariants.id),
		quantity: integer('quantity').notNull(),
		productName: text('product_name').notNull(),
		variantName: text('variant_name').notNull(),
		packagePrice: integer('package_price').notNull(),
		extraDailyPrice: integer('extra_daily_price').notNull()
	},
	(t) => [
		unique('reservation_items_reservation_variant_unique').on(t.reservationId, t.variantId),
		index('reservation_items_variant_idx').on(t.variantId),
		check('reservation_items_quantity_check', sql`${t.quantity} > 0`),
		check(
			'reservation_items_prices_check',
			sql`${t.packagePrice} >= 0 and ${t.extraDailyPrice} >= 0`
		)
	]
);

export const rentalTransactions = pgTable(
	'rental_transactions',
	{
		id: id(),
		code: text('code').notNull().unique(),
		customerId: uuid('customer_id')
			.notNull()
			.references(() => customers.id),
		sourceReservationId: uuid('source_reservation_id').unique(),
		startDate: date('start_date', { mode: 'string' }).notNull(),
		returnDate: date('return_date', { mode: 'string' }).notNull(),
		status: text('status').notNull().default('Reservasi'),
		paymentMethod: text('payment_method').notNull().default('-'),
		discount: integer('discount').notNull().default(0),
		deposit: integer('deposit').notNull().default(0),
		notes: text('notes').notNull().default(''),
		completedAt: timestamp('completed_at', { withTimezone: true }),
		createdBy: text('created_by').references(() => user.id),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('rental_transactions_customer_idx').on(t.customerId),
		index('rental_transactions_range_idx').on(t.startDate, t.returnDate),
		index('rental_transactions_status_idx').on(t.status),
		check('rental_transactions_dates_check', sql`${t.returnDate} >= ${t.startDate}`),
		check('rental_transactions_money_check', sql`${t.discount} >= 0 and ${t.deposit} >= 0`),
		check(
			'rental_transactions_status_check',
			sql`${t.status} in ('Reservasi', 'Siap diambil', 'Sedang disewa', 'Selesai', 'Dibatalkan')`
		)
	]
);

export const rentalItems = pgTable(
	'rental_items',
	{
		id: id(),
		transactionId: uuid('transaction_id')
			.notNull()
			.references(() => rentalTransactions.id, { onDelete: 'cascade' }),
		variantId: uuid('variant_id')
			.notNull()
			.references(() => productVariants.id),
		productName: text('product_name').notNull(),
		variantName: text('variant_name').notNull(),
		quantity: integer('quantity').notNull(),
		packagePrice: integer('package_price').notNull(),
		extraDailyPrice: integer('extra_daily_price').notNull()
	},
	(t) => [
		unique('rental_items_transaction_variant_unique').on(t.transactionId, t.variantId),
		index('rental_items_variant_idx').on(t.variantId),
		check('rental_items_quantity_check', sql`${t.quantity} > 0`),
		check('rental_items_prices_check', sql`${t.packagePrice} >= 0 and ${t.extraDailyPrice} >= 0`)
	]
);

export const rentalItemUnits = pgTable(
	'rental_item_units',
	{
		id: id(),
		rentalItemId: uuid('rental_item_id')
			.notNull()
			.references(() => rentalItems.id, { onDelete: 'cascade' }),
		unitId: uuid('unit_id')
			.notNull()
			.references(() => inventoryUnits.id)
	},
	(t) => [
		unique('rental_item_units_item_unit_unique').on(t.rentalItemId, t.unitId),
		index('rental_item_units_unit_idx').on(t.unitId)
	]
);

export const payments = pgTable(
	'payments',
	{
		id: id(),
		transactionId: uuid('transaction_id').references(() => rentalTransactions.id),
		reservationId: uuid('reservation_id').references(() => reservations.id),
		amount: integer('amount').notNull(),
		method: text('method').notNull(),
		kind: text('kind').notNull(),
		note: text('note').notNull().default(''),
		actorId: text('actor_id').references(() => user.id),
		createdAt: createdAt()
	},
	(t) => [
		index('payments_transaction_idx').on(t.transactionId),
		index('payments_reservation_idx').on(t.reservationId),
		check('payments_amount_check', sql`${t.amount} > 0`),
		check(
			'payments_kind_check',
			sql`${t.kind} in ('rental', 'deposit', 'refund', 'charge', 'adjustment')`
		),
		check('payments_owner_check', sql`num_nonnulls(${t.transactionId}, ${t.reservationId}) = 1`)
	]
);

export const returns = pgTable(
	'returns',
	{
		id: id(),
		transactionId: uuid('transaction_id')
			.notNull()
			.unique()
			.references(() => rentalTransactions.id),
		status: text('status').notNull().default('Menunggu'),
		actualReturnDate: date('actual_return_date', { mode: 'string' }),
		manualFee: integer('manual_fee').notNull().default(0),
		manualFeeReason: text('manual_fee_reason'),
		notes: text('notes').notNull().default(''),
		completedAt: timestamp('completed_at', { withTimezone: true }),
		completedBy: text('completed_by').references(() => user.id),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('returns_status_idx').on(t.status),
		check('returns_manual_fee_check', sql`${t.manualFee} >= 0`),
		check('returns_status_check', sql`${t.status} in ('Menunggu', 'Selesai')`)
	]
);

export const returnInspections = pgTable(
	'return_inspections',
	{
		id: id(),
		returnId: uuid('return_id')
			.notNull()
			.references(() => returns.id, { onDelete: 'cascade' }),
		rentalItemId: uuid('rental_item_id')
			.notNull()
			.references(() => rentalItems.id),
		unitId: uuid('unit_id').references(() => inventoryUnits.id),
		condition: text('condition').notNull(),
		quantity: integer('quantity').notNull(),
		damageFee: integer('damage_fee').notNull().default(0),
		lostFee: integer('lost_fee').notNull().default(0),
		notes: text('notes').notNull().default(''),
		inspected: boolean('inspected').notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('return_inspections_return_idx').on(t.returnId),
		index('return_inspections_item_idx').on(t.rentalItemId),
		check('return_inspections_quantity_check', sql`${t.quantity} > 0`),
		check('return_inspections_fees_check', sql`${t.damageFee} >= 0 and ${t.lostFee} >= 0`),
		check(
			'return_inspections_condition_check',
			sql`${t.condition} in ('Baik', 'Perlu dibersihkan', 'Rusak ringan', 'Rusak berat', 'Hilang')`
		)
	]
);

export const maintenanceRecords = pgTable(
	'maintenance_records',
	{
		id: id(),
		unitId: uuid('unit_id').references(() => inventoryUnits.id),
		variantId: uuid('variant_id')
			.notNull()
			.references(() => productVariants.id),
		sourceReturnId: uuid('source_return_id').references(() => returns.id),
		quantity: integer('quantity').notNull().default(1),
		status: text('status').notNull().default('Menunggu pemeriksaan'),
		damageLevel: text('damage_level').notNull(),
		issue: text('issue').notNull(),
		source: text('source').notNull(),
		location: text('location').notNull(),
		assignee: text('assignee').notNull().default('Belum ditentukan'),
		estimatedCost: integer('estimated_cost').notNull().default(0),
		actualCost: integer('actual_cost').notNull().default(0),
		actions: text('actions').notNull().default(''),
		notes: text('notes').notNull().default(''),
		reportedAt: timestamp('reported_at', { withTimezone: true }).defaultNow().notNull(),
		startedAt: timestamp('started_at', { withTimezone: true }),
		completedAt: timestamp('completed_at', { withTimezone: true }),
		createdBy: text('created_by').references(() => user.id),
		updatedAt: updatedAt()
	},
	(t) => [
		index('maintenance_variant_idx').on(t.variantId),
		index('maintenance_unit_idx').on(t.unitId),
		index('maintenance_status_idx').on(t.status),
		check('maintenance_quantity_check', sql`${t.quantity} > 0`),
		check('maintenance_costs_check', sql`${t.estimatedCost} >= 0 and ${t.actualCost} >= 0`),
		check('maintenance_damage_check', sql`${t.damageLevel} in ('Ringan', 'Sedang', 'Berat')`),
		check(
			'maintenance_status_check',
			sql`${t.status} in ('Menunggu pemeriksaan', 'Menunggu perbaikan', 'Sedang dikerjakan', 'Selesai', 'Tidak dapat diperbaiki')`
		)
	]
);

export * from './auth.schema';
