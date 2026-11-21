import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	getProduct,
	InventoryError,
	updateProduct,
	type ProductUpdateInput
} from '#lib/server/services/inventory.ts';

export const load: PageServerLoad = async ({ params }) => {
	const product = await getProduct(params.id);
	if (!product) error(404, 'Produk tidak ditemukan');
	return { product };
};
export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await updateProduct(
				params.id,
				JSON.parse(String(data.get('product'))) as ProductUpdateInput,
				locals.user!.id
			);
		} catch (error) {
			if (error instanceof InventoryError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data produk tidak valid' });
			throw error;
		}
		redirect(303, `/inventaris/${params.id}`);
	}
};
