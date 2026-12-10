import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	categories,
	inventoryMovements,
	inventoryUnits,
	maintenanceRecords,
	products,
	productVariants,
	rentalItems,
	rentalItemUnits,
	rentalTransactions,
	user
} from '../db/schema';
import type {
	InventoryActivity,
	InventoryProduct,
	ProductUnit,
	TrackingMode
} from '#lib/inventory/types';

type VariantInput = {
	id?: string;
	name: string;
	sku: string;
	packagePrice: number;
	extraDailyPrice: number;
	stock?: number;
	lowStockThreshold: number;
};
type UnitInput = {
	variantSku?: string;
	code: string;
	condition: ProductUnit['condition'];
	location: string;
};
export type ProductInput = {
	name: string;
	sku: string;
	category: string;
	brand: string;
	description: string;
	icon: string;
	trackingMode: TrackingMode;
	variants: VariantInput[];
	units: UnitInput[];
};
export type ProductUpdateInput = Omit<ProductInput, 'sku' | 'icon' | 'trackingMode' | 'units'> & {
	sku?: string;
};

export class InventoryError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

function required(value: unknown, label: string) {
	if (typeof value !== 'string' || !value.trim()) throw new InventoryError(`${label} wajib diisi`);
	return value.trim();
}
export const integer = (value: unknown, min = 0): value is number =>
	typeof value === 'number' && Number.isInteger(value) && value >= min && value <= 2_147_483_647;
export const uuid = (value: unknown): value is string =>
	typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const conditions = new Set(['Baik', 'Perlu pemeriksaan', 'Rusak']);

function validateProduct(input: ProductUpdateInput) {
	if (!input || typeof input.brand !== 'string' || typeof input.description !== 'string')
		throw new InventoryError('Data produk tidak valid');
	required(input.name, 'Nama produk');
	if (input.sku !== undefined) required(input.sku, 'SKU produk');
	required(input.category, 'Kategori');
	if (!Array.isArray(input.variants) || !input.variants.length)
		throw new InventoryError('Minimal satu varian wajib diisi');
	const skus = new Set<string>();
	const ids = new Set<string>();
	for (const variant of input.variants) {
		required(variant?.name, 'Nama varian');
		const sku = required(variant.sku, 'SKU varian');
		if (skus.has(sku)) throw new InventoryError('SKU varian harus unik', 409);
		skus.add(sku);
		if (variant.id !== undefined) {
			if (!uuid(variant.id) || ids.has(variant.id))
				throw new InventoryError('ID varian tidak valid');
			ids.add(variant.id);
		}
		if (
			!integer(variant.packagePrice) ||
			!integer(variant.extraDailyPrice) ||
			!integer(variant.lowStockThreshold) ||
			!integer(variant.stock === undefined ? 0 : variant.stock)
		)
			throw new InventoryError('Stok dan harga harus bilangan bulat tidak negatif');
	}
}

export function validateNewProduct(input: ProductInput) {
	validateProduct(input);
	required(input.sku, 'SKU produk');
	if (!['quantity', 'unit'].includes(input.trackingMode) || typeof input.icon !== 'string')
		throw new InventoryError('Model stok tidak valid');
	if (!Array.isArray(input.units) || (input.trackingMode === 'unit' && !input.units.length))
		throw new InventoryError('Minimal satu unit wajib diisi');
	const codes = new Set<string>();
	for (const unit of input.units) {
		const code = required(unit?.code, 'Kode unit');
		required(unit.location, 'Lokasi unit');
		if (!conditions.has(unit.condition)) throw new InventoryError('Kondisi unit tidak valid');
		if (codes.has(code)) throw new InventoryError('Kode unit harus unik', 409);
		codes.add(code);
		if (
			!(unit.variantSku === undefined && input.variants.length === 1) &&
			!(
				typeof unit.variantSku === 'string' &&
				input.variants.some((variant) => variant.sku.trim() === unit.variantSku!.trim())
			)
		)
			throw new InventoryError('Pilih varian untuk setiap unit');
	}
}

export function inventoryConflict(error: unknown) {
	const cause = error as { cause?: { code?: string }; code?: string } | null;
	return (cause?.cause?.code ?? cause?.code) === '23505';
}

async function categoryId(name: string, tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) {
	const category = required(name, 'Kategori');
	const [row] = await tx
		.insert(categories)
		.values({ name: category })
		.onConflictDoUpdate({ target: categories.name, set: { name: category } })
		.returning();
	return row.id;
}

export async function createProduct(
	input: ProductInput,
	actorId: string | null,
	photoKey?: string
) {
	validateNewProduct(input);
	return db.transaction(async (tx) => {
		const [product] = await tx
			.insert(products)
			.values({
				categoryId: await categoryId(input.category, tx),
				name: required(input.name, 'Nama produk'),
				sku: required(input.sku, 'SKU produk'),
				brand: input.brand.trim() || null,
				description: input.description.trim() || null,
				icon: input.icon || 'box',
				photoKey,
				trackingMode: input.trackingMode
			})
			.returning();
		const variants = await tx
			.insert(productVariants)
			.values(
				input.variants.map((variant) => ({
					productId: product.id,
					name: variant.name.trim(),
					sku: variant.sku.trim(),
					packagePrice: variant.packagePrice,
					extraDailyPrice: variant.extraDailyPrice,
					lowStockThreshold: variant.lowStockThreshold
				}))
			)
			.returning();
		if (input.trackingMode === 'quantity') {
			const movements = variants
				.map((variant, i) => ({
					variantId: variant.id,
					quantity: input.variants[i].stock ?? 0,
					type: 'initial',
					reason: 'Stok awal',
					actorId
				}))
				.filter((item) => item.quantity > 0);
			if (movements.length) await tx.insert(inventoryMovements).values(movements);
		} else {
			const units = await tx
				.insert(inventoryUnits)
				.values(
					input.units.map((unit) => ({
						variantId:
							unit.variantSku === undefined
								? variants[0].id
								: variants.find((variant) => variant.sku === unit.variantSku!.trim())!.id,
						code: required(unit.code, 'Kode unit'),
						condition: unit.condition,
						location: required(unit.location, 'Lokasi unit')
					}))
				)
				.returning();
			const damaged = units.filter((unit) => unit.condition !== 'Baik');
			if (damaged.length)
				await tx.insert(maintenanceRecords).values(
					damaged.map((unit) => ({
						unitId: unit.id,
						variantId: unit.variantId,
						damageLevel: unit.condition === 'Rusak' ? 'Berat' : 'Ringan',
						issue: unit.condition,
						source: 'Inventaris',
						location: unit.location,
						createdBy: actorId
					}))
				);
		}
		return product;
	});
}

export async function updateProduct(
	id: string,
	input: ProductUpdateInput,
	_actorId: string | null,
	photoKey?: string
) {
	if (!uuid(id)) throw new InventoryError('Produk tidak ditemukan', 404);
	validateProduct(input);
	return db.transaction(async (tx) => {
		const [previous] = await tx
			.select({ photoKey: products.photoKey })
			.from(products)
			.where(and(eq(products.id, id), isNull(products.archivedAt)))
			.for('update');
		if (!previous) throw new InventoryError('Produk tidak ditemukan', 404);
		const [product] = await tx
			.update(products)
			.set({
				categoryId: await categoryId(input.category, tx),
				name: required(input.name, 'Nama produk'),
				sku: input.sku?.trim(),
				brand: input.brand.trim() || null,
				description: input.description.trim() || null,
				photoKey
			})
			.where(and(eq(products.id, id), isNull(products.archivedAt)))
			.returning();
		if (!product) throw new InventoryError('Produk tidak ditemukan', 404);
		for (const variant of input.variants) {
			if (variant.id) {
				const [updated] = await tx
					.update(productVariants)
					.set({
						name: variant.name.trim(),
						sku: variant.sku.trim(),
						packagePrice: variant.packagePrice,
						extraDailyPrice: variant.extraDailyPrice,
						lowStockThreshold: variant.lowStockThreshold
					})
					.where(and(eq(productVariants.id, variant.id), eq(productVariants.productId, id)))
					.returning();
				if (!updated) throw new InventoryError('Varian tidak ditemukan', 404);
			} else
				await tx.insert(productVariants).values({
					productId: id,
					name: variant.name.trim(),
					sku: variant.sku.trim(),
					packagePrice: variant.packagePrice,
					extraDailyPrice: variant.extraDailyPrice,
					lowStockThreshold: variant.lowStockThreshold
				});
		}
		return { ...product, previousPhotoKey: previous.photoKey };
	});
}

export async function adjustStock(
	input: {
		variantId: string;
		type: 'add' | 'remove' | 'correction';
		amount: number;
		reason: string;
		productId?: string;
	},
	actorId: string | null
) {
	if (!uuid(input.variantId) || (input.productId !== undefined && !uuid(input.productId)))
		throw new InventoryError('Varian tidak ditemukan', 404);
	if (
		!['add', 'remove', 'correction'].includes(input.type) ||
		!integer(input.amount, input.type === 'correction' ? 0 : 1)
	)
		throw new InventoryError('Jumlah penyesuaian tidak valid');
	const reason = required(input.reason, 'Alasan');
	return db.transaction(async (tx) => {
		const [variant] = await tx
			.select({ id: productVariants.id, trackingMode: products.trackingMode })
			.from(productVariants)
			.innerJoin(products, eq(products.id, productVariants.productId))
			.where(
				and(
					eq(productVariants.id, input.variantId),
					input.productId === undefined ? undefined : eq(products.id, input.productId),
					isNull(productVariants.archivedAt),
					isNull(products.archivedAt)
				)
			)
			.for('update');
		if (!variant) throw new InventoryError('Varian tidak ditemukan', 404);
		if (variant.trackingMode !== 'quantity')
			throw new InventoryError('Stok unit diubah melalui data unit');
		const [total] = await tx
			.select({ stock: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int` })
			.from(inventoryMovements)
			.where(eq(inventoryMovements.variantId, input.variantId));
		const delta =
			input.type === 'correction'
				? input.amount - total.stock
				: input.type === 'remove'
					? -input.amount
					: input.amount;
		if (!delta) return;
		if (total.stock + delta < 0) throw new InventoryError('Stok tidak mencukupi', 409);
		if (!integer(total.stock + delta)) throw new InventoryError('Jumlah stok melebihi batas');
		await tx.insert(inventoryMovements).values({
			variantId: input.variantId,
			quantity: delta,
			type: input.type,
			reason,
			actorId
		});
	});
}

async function lockUnitVariant(
	tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
	variantId: string,
	productId?: string
) {
	if (!uuid(variantId) || (productId !== undefined && !uuid(productId)))
		throw new InventoryError('Varian tidak ditemukan', 404);
	const [variant] = await tx
		.select({ id: productVariants.id })
		.from(productVariants)
		.innerJoin(products, eq(products.id, productVariants.productId))
		.where(
			and(
				eq(productVariants.id, variantId),
				productId === undefined ? undefined : eq(products.id, productId),
				eq(products.trackingMode, 'unit'),
				isNull(products.archivedAt),
				isNull(productVariants.archivedAt)
			)
		)
		.for('update');
	if (!variant) throw new InventoryError('Varian unit tidak ditemukan', 404);
}

export async function addUnit(
	productId: string,
	variantId: string,
	code: string,
	location: string
) {
	return db.transaction(async (tx) => {
		await lockUnitVariant(tx, variantId, productId);
		const [unit] = await tx
			.insert(inventoryUnits)
			.values({
				variantId,
				code: required(code, 'Kode unit'),
				location: required(location, 'Lokasi')
			})
			.returning();
		return unit;
	});
}

export async function updateUnit(
	input: { id: string; condition: ProductUnit['condition']; location: string; productId?: string },
	actorId: string | null
) {
	if (!uuid(input.id)) throw new InventoryError('Unit tidak ditemukan', 404);
	if (!conditions.has(input.condition)) throw new InventoryError('Kondisi unit tidak valid');
	const location = required(input.location, 'Lokasi');
	return db.transaction(async (tx) => {
		const [current] = await tx
			.select()
			.from(inventoryUnits)
			.where(and(eq(inventoryUnits.id, input.id), isNull(inventoryUnits.archivedAt)));
		if (!current) throw new InventoryError('Unit tidak ditemukan', 404);
		await lockUnitVariant(tx, current.variantId, input.productId);
		const [locked] = await tx
			.select()
			.from(inventoryUnits)
			.where(and(eq(inventoryUnits.id, input.id), isNull(inventoryUnits.archivedAt)))
			.for('update');
		if (!locked) throw new InventoryError('Unit tidak ditemukan', 404);
		const [active] = await tx
			.select({ id: maintenanceRecords.id })
			.from(maintenanceRecords)
			.where(and(eq(maintenanceRecords.unitId, input.id), isNull(maintenanceRecords.completedAt)))
			.limit(1);
		if (active && input.condition === 'Baik')
			throw new InventoryError('Selesaikan perawatan sebelum menandai unit baik', 409);
		if (input.condition !== locked.condition) {
			const [rented] = await tx
				.select({ id: rentalItemUnits.id })
				.from(rentalItemUnits)
				.innerJoin(rentalItems, eq(rentalItems.id, rentalItemUnits.rentalItemId))
				.innerJoin(rentalTransactions, eq(rentalTransactions.id, rentalItems.transactionId))
				.where(
					and(eq(rentalItemUnits.unitId, input.id), eq(rentalTransactions.status, 'Sedang disewa'))
				)
				.limit(1);
			if (rented) throw new InventoryError('Periksa kondisi unit melalui pengembalian', 409);
		}
		const [unit] = await tx
			.update(inventoryUnits)
			.set({ condition: input.condition, location })
			.where(eq(inventoryUnits.id, input.id))
			.returning();
		if (!active && locked.condition !== input.condition && input.condition !== 'Baik') {
			await tx.insert(maintenanceRecords).values({
				unitId: unit.id,
				variantId: unit.variantId,
				damageLevel: input.condition === 'Rusak' ? 'Berat' : 'Ringan',
				issue: input.condition,
				source: 'Inventaris',
				location,
				createdBy: actorId
			});
		}
		return unit;
	});
}

export async function archiveProduct(id: string, _actorId: string | null) {
	if (!uuid(id)) throw new InventoryError('Produk tidak ditemukan', 404);
	const [product] = await db
		.update(products)
		.set({ archivedAt: new Date() })
		.where(and(eq(products.id, id), isNull(products.archivedAt)))
		.returning();
	if (!product) throw new InventoryError('Produk tidak ditemukan', 404);
	return product;
}

export async function listProducts(id?: string): Promise<InventoryProduct[]> {
	const productRows = await db
		.select({ product: products, category: categories.name })
		.from(products)
		.innerJoin(categories, eq(categories.id, products.categoryId))
		.where(and(isNull(products.archivedAt), id === undefined ? undefined : eq(products.id, id)))
		.orderBy(products.name);
	if (!productRows.length) return [];
	const productIds = productRows.map(({ product }) => product.id);
	const variants = await db
		.select()
		.from(productVariants)
		.where(and(inArray(productVariants.productId, productIds), isNull(productVariants.archivedAt)));
	const variantIds = variants.map((variant) => variant.id);
	const movements = variantIds.length
		? await db
				.select({
					variantId: inventoryMovements.variantId,
					stock: sql<number>`coalesce(sum(${inventoryMovements.quantity}), 0)::int`
				})
				.from(inventoryMovements)
				.where(inArray(inventoryMovements.variantId, variantIds))
				.groupBy(inventoryMovements.variantId)
		: [];
	const units = variantIds.length
		? await db
				.select()
				.from(inventoryUnits)
				.where(
					and(inArray(inventoryUnits.variantId, variantIds), isNull(inventoryUnits.archivedAt))
				)
		: [];
	const stockByVariant = new Map(movements.map((row) => [row.variantId, row.stock]));
	return productRows.map(({ product, category }) => {
		const ownVariants = variants
			.filter((variant) => variant.productId === product.id)
			.map((variant) => {
				const ownUnits = units.filter((unit) => unit.variantId === variant.id);
				const stock =
					product.trackingMode === 'unit' ? ownUnits.length : (stockByVariant.get(variant.id) ?? 0);
				const available =
					product.trackingMode === 'unit'
						? ownUnits.filter((unit) => unit.condition === 'Baik').length
						: stock;
				return {
					id: variant.id,
					sku: variant.sku,
					name: variant.name,
					packagePrice: variant.packagePrice,
					extraDailyPrice: variant.extraDailyPrice,
					stock,
					available,
					lowStockThreshold: variant.lowStockThreshold
				};
			});
		const available = ownVariants.reduce((sum, variant) => sum + variant.available, 0);
		const hasMaintenance = units.some(
			(unit) =>
				ownVariants.some((variant) => variant.id === unit.variantId) && unit.condition !== 'Baik'
		);
		const low = ownVariants.some((variant) => variant.available <= variant.lowStockThreshold);
		return {
			id: product.id,
			name: product.name,
			sku: product.sku,
			category,
			trackingMode: product.trackingMode as TrackingMode,
			status: hasMaintenance
				? 'Perawatan'
				: available === 0
					? 'Habis'
					: low
						? 'Stok rendah'
						: 'Tersedia',
			variants: ownVariants,
			icon: product.icon,
			photoKey: product.photoKey,
			brand: product.brand ?? undefined,
			description: product.description ?? undefined
		};
	});
}

export async function getProduct(id: string) {
	if (!uuid(id)) return undefined;
	const [product] = await listProducts(id);
	if (!product) return undefined;
	const variantIds = product.variants.map((variant) => variant.id);
	const unitRows = variantIds.length
		? await db
				.select()
				.from(inventoryUnits)
				.where(
					and(inArray(inventoryUnits.variantId, variantIds), isNull(inventoryUnits.archivedAt))
				)
		: [];
	const units: ProductUnit[] = unitRows.map((unit) => ({
		id: unit.id,
		variantId: unit.variantId,
		variantName: product.variants.find((variant) => variant.id === unit.variantId)?.name ?? '',
		code: unit.code,
		condition: unit.condition as ProductUnit['condition'],
		location: unit.location,
		status: unit.condition === 'Baik' ? 'Tersedia' : 'Perawatan'
	}));
	const movements = variantIds.length
		? await db
				.select({ item: inventoryMovements, actor: user.name })
				.from(inventoryMovements)
				.leftJoin(user, eq(user.id, inventoryMovements.actorId))
				.where(inArray(inventoryMovements.variantId, variantIds))
				.orderBy(desc(inventoryMovements.createdAt))
				.limit(50)
		: [];
	const activities: InventoryActivity[] = movements.map(({ item, actor }) => ({
		id: item.id,
		type: 'stock',
		title: item.type,
		detail: `${item.quantity > 0 ? '+' : ''}${item.quantity} · ${item.reason}`,
		actor: actor ?? 'Sistem',
		date: item.createdAt.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
	}));
	return { ...product, units, activities };
}
