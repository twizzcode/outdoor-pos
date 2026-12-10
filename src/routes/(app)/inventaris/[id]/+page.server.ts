import { error, fail, redirect } from '@sveltejs/kit';
import { productPhotoUrl } from '#lib/server/product-photos.ts';
import type { Actions, PageServerLoad } from './$types';
import {
	addUnit,
	adjustStock,
	archiveProduct,
	getProduct,
	inventoryConflict,
	InventoryError,
	updateUnit
} from '#lib/server/services/inventory.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) redirect(303, '/login');
	const product = await getProduct(params.id);
	if (!product) error(404, 'Produk tidak ditemukan');
	return { product, photoUrl: await productPhotoUrl(product.photoKey) };
};
function actionFailure(error: unknown) {
	if (error instanceof InventoryError) return fail(error.status, { message: error.message });
	if (inventoryConflict(error)) return fail(409, { message: 'Kode unit sudah digunakan' });
	throw error;
}
export const actions: Actions = {
	adjust: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			const data = await request.formData();
			const amount = data.get('amount');
			await adjustStock(
				{
					productId: params.id,
					variantId: String(data.get('variantId') ?? ''),
					type: String(data.get('type')) as 'add' | 'remove' | 'correction',
					amount: typeof amount === 'string' && amount.trim() ? Number(amount) : NaN,
					reason: String(data.get('reason') ?? '')
				},
				locals.user.id
			);
			return { success: true };
		} catch (error) {
			return actionFailure(error);
		}
	},
	addUnit: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			const data = await request.formData();
			await addUnit(
				params.id,
				String(data.get('variantId') ?? ''),
				String(data.get('code') ?? ''),
				String(data.get('location') ?? '')
			);
			return { success: true };
		} catch (error) {
			return actionFailure(error);
		}
	},
	unit: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			const data = await request.formData();
			await updateUnit(
				{
					productId: params.id,
					id: String(data.get('id') ?? ''),
					condition: String(data.get('condition')) as 'Baik' | 'Perlu pemeriksaan' | 'Rusak',
					location: String(data.get('location') ?? '')
				},
				locals.user.id
			);
			return { success: true };
		} catch (error) {
			return actionFailure(error);
		}
	},
	archive: async ({ params, locals }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			await archiveProduct(params.id, locals.user.id);
		} catch (error) {
			return actionFailure(error);
		}
		redirect(303, '/inventaris');
	}
};
