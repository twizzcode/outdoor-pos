import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import {
	createCustomer,
	CustomerError,
	type CustomerInput
} from '#lib/server/services/customers.ts';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			await createCustomer(
				JSON.parse(String(data.get('customer'))) as CustomerInput,
				locals.user!.id
			);
		} catch (error) {
			if (error instanceof CustomerError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data pelanggan tidak valid' });
			throw error;
		}
		redirect(303, '/pelanggan');
	}
};
