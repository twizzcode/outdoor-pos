import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	CustomerError,
	getCustomer,
	updateCustomer,
	type CustomerInput
} from '#lib/server/services/customers.ts';

export const load: PageServerLoad = async ({ params }) => {
	const customer = await getCustomer(params.id);
	if (!customer) error(404, 'Pelanggan tidak ditemukan');
	return { customer };
};
export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await updateCustomer(
				params.id,
				JSON.parse(String(data.get('customer'))) as CustomerInput,
				locals.user!.id
			);
		} catch (error) {
			if (error instanceof CustomerError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data pelanggan tidak valid' });
			throw error;
		}
		redirect(303, `/pelanggan/${params.id}`);
	}
};
