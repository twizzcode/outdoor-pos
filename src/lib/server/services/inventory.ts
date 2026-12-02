import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	categories,
	inventoryMovements,
	inventoryUnits,
	products,
	productVariants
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
	variantId?: string;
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
export type ProductUpdateInput = Omit<ProductInput, 'sku' | 'icon' | 'trackingMode' | 'units'>;

export class InventoryError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

function required(value: string, label: string) {
	const result = value.trim();
	if (!result) throw new InventoryError(`${label} wajib diisi`);
	return result;
}
function validateVariants(variants: VariantInput[]) {
	if (!variants.length) throw new InventoryError('Minimal satu varian wajib diisi');
	const skus = new Set<string>();
	for (const variant of variants) {
		required(variant.name, 'Nama varian');
		const sku = required(variant.sku, 'SKU varian');
		if (skus.has(sku)) throw new InventoryError('SKU varian harus unik', 409);
		skus.add(sku);
		if (
			variant.packagePrice < 0 ||
			variant.extraDailyPrice < 0 ||
			variant.lowStockThreshold < 0 ||
			(variant.stock ?? 0) < 0
		)
			throw new InventoryError('Nilai stok dan harga tidak boleh negatif');
	}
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
	validateVariants(input.variants);
	if (input.trackingMode === 'unit' && !input.units.length)
		throw new InventoryError('Minimal satu unit wajib diisi');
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
			await tx.insert(inventoryUnits).values(
				input.units.map((unit) => ({
					variantId:
						unit.variantId && variants.some((v) => v.id === unit.variantId)
							? unit.variantId
							: variants[0].id,
					code: required(unit.code, 'Kode unit'),
					condition: unit.condition,
					location: required(unit.location, 'Lokasi unit')
				}))
			);
		}
		return product;
	});
}

export async function updateProduct(
	id: string,
	input: ProductUpdateInput,
	_actorId: string | null
) {
	validateVariants(input.variants);
	return db.transaction(async (tx) => {
		const [product] = await tx
			.update(products)
			.set({
				categoryId: await categoryId(input.category, tx),
				name: required(input.name, 'Nama produk'),
				brand: input.brand.trim() || null,
				description: input.description.trim() || null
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
		return product;
	});
}

export async function adjustStock(
	input: {
		variantId: string;
		type: 'add' | 'remove' | 'correction';
		amount: number;
		reason: string;
	},
	actorId: string | null
) {
	if (!Number.isInteger(input.amount) || input.amount < 1)
		throw new InventoryError('Jumlah wajib bilangan positif');
	return db.transaction(async (tx) => {
		const [variant] = await tx
			.select({ id: productVariants.id, trackingMode: products.trackingMode })
			.from(productVariants)
			.innerJoin(products, eq(products.id, productVariants.productId))
			.where(eq(productVariants.id, input.variantId))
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
		await tx.insert(inventoryMovements).values({
			variantId: input.variantId,
			quantity: delta,
			type: input.type,
			reason: required(input.reason, 'Alasan'),
			actorId
		});
	});
}

export async function updateUnit(
	input: { id: string; condition: ProductUnit['condition']; location: string },
	_actorId: string | null
) {
	const [unit] = await db
		.update(inventoryUnits)
		.set({ condition: input.condition, location: required(input.location, 'Lokasi') })
		.where(and(eq(inventoryUnits.id, input.id), isNull(inventoryUnits.archivedAt)))
		.returning();
	if (!unit) throw new InventoryError('Unit tidak ditemukan', 404);
	return unit;
}

export async function archiveProduct(id: string, _actorId: string | null) {
	const [product] = await db
		.update(products)
		.set({ archivedAt: new Date() })
		.where(and(eq(products.id, id), isNull(products.archivedAt)))
		.returning();
	if (!product) throw new InventoryError('Produk tidak ditemukan', 404);
	return product;
}

export async function listProducts(): Promise<InventoryProduct[]> {
	const productRows = await db
		.select({ product: products, category: categories.name })
		.from(products)
		.innerJoin(categories, eq(categories.id, products.categoryId))
		.where(isNull(products.archivedAt))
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
	const product = (await listProducts()).find((item) => item.id === id);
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
				.select()
				.from(inventoryMovements)
				.where(inArray(inventoryMovements.variantId, variantIds))
				.orderBy(desc(inventoryMovements.createdAt))
				.limit(50)
		: [];
	const activities: InventoryActivity[] = movements.map((item) => ({
		id: item.id,
		type: 'stock',
		title: item.type,
		detail: `${item.quantity > 0 ? '+' : ''}${item.quantity} · ${item.reason}`,
		actor: 'Admin',
		date: item.createdAt.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
	}));
	return { ...product, units, activities };
}
