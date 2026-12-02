import { error, fail, redirect } from '@sveltejs/kit';
import { cdnFiles } from '#lib/server/product-photos.ts';
import type { Actions, PageServerLoad } from './$types';
import {
	adjustStock,
	archiveProduct,
	getProduct,
	InventoryError,
	updateUnit
} from '#lib/server/services/inventory.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) redirect(303, '/login');
	const product = await getProduct(params.id);
	if (!product) error(404, 'Produk tidak ditemukan');
	const photoUrl = product.photoKey
		? await cdnFiles().url(product.photoKey, { expiresIn: 900 })
		: null;
	return { product, photoUrl };
};
export const actions: Actions = {
	adjust: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			await adjustStock(
				{
					variantId: String(data.get('variantId')),
					type: String(data.get('type')) as 'add' | 'remove' | 'correction',
					amount: Number(data.get('amount')),
					reason: String(data.get('reason'))
				},
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof InventoryError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	unit: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			await updateUnit(
				{
					id: String(data.get('id')),
					condition: String(data.get('condition')) as 'Baik' | 'Perlu pemeriksaan' | 'Rusak',
					location: String(data.get('location'))
				},
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof InventoryError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	archive: async ({ params, locals }) => {
		try {
			await archiveProduct(params.id, locals.user!.id);
		} catch (error) {
			if (error instanceof InventoryError) return fail(error.status, { message: error.message });
			throw error;
		}
		redirect(303, '/inventaris');
	}
};
