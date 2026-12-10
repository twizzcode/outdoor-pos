import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	deleteProductPhoto,
	ProductPhotoError,
	productPhotoUrl,
	withProductPhoto
} from '#lib/server/product-photos.ts';
import {
	getProduct,
	inventoryConflict,
	InventoryError,
	updateProduct,
	type ProductUpdateInput
} from '#lib/server/services/inventory.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, '/login');
	const product = await getProduct(params.id);
	if (!product) error(404, 'Produk tidak ditemukan');
	return { product, photoUrl: await productPhotoUrl(product.photoKey) };
};

export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			const data = await request.formData();
			const input = JSON.parse(String(data.get('product'))) as ProductUpdateInput;
			const actorId = locals.user.id;
			const updated = await withProductPhoto(data.get('photo'), (key) =>
				updateProduct(params.id, input, actorId, key)
			);
			if (updated.previousPhotoKey && updated.previousPhotoKey !== updated.photoKey)
				await deleteProductPhoto(updated.previousPhotoKey);
		} catch (error) {
			if (error instanceof InventoryError || error instanceof ProductPhotoError)
				return fail(error.status, { message: error.message });
			if (inventoryConflict(error)) return fail(409, { message: 'SKU sudah digunakan' });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data produk tidak valid' });
			throw error;
		}
		redirect(303, `/inventaris/${params.id}`);
	}
};
