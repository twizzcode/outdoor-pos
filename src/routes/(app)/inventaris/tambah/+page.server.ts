import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import {
	createProduct,
	InventoryError,
	type ProductInput
} from '#lib/server/services/inventory.ts';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			await createProduct(JSON.parse(String(data.get('product'))) as ProductInput, locals.user!.id);
		} catch (error) {
			if (error instanceof InventoryError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data produk tidak valid' });
			throw error;
		}
		redirect(303, '/inventaris');
	}
};
