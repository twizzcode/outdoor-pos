import { fail, redirect } from '@sveltejs/kit';
import { ProductPhotoError, withProductPhoto } from '#lib/server/product-photos.ts';
import type { Actions } from './$types';
import {
	createProduct,
	inventoryConflict,
	InventoryError,
	validateNewProduct,
	type ProductInput
} from '#lib/server/services/inventory.ts';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			const data = await request.formData();
			const input = JSON.parse(String(data.get('product'))) as ProductInput;
			validateNewProduct(input);
			const actorId = locals.user.id;
			await withProductPhoto(data.get('photo'), (key) => createProduct(input, actorId, key));
		} catch (error) {
			if (error instanceof InventoryError || error instanceof ProductPhotoError)
				return fail(error.status, { message: error.message });
			if (inventoryConflict(error))
				return fail(409, { message: 'SKU atau kode unit sudah digunakan' });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data produk tidak valid' });
			throw error;
		}
		redirect(303, '/inventaris');
	}
};
