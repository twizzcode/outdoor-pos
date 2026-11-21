import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	CustomerError,
	getCustomerMetrics,
	listCustomers,
	setCustomerStatus
} from '#lib/server/services/customers.ts';

export const load: PageServerLoad = async () => {
	const customers = await listCustomers();
	return {
		customers: await Promise.all(
			customers.map(async (customer) => ({
				...customer,
				metrics: await getCustomerMetrics(customer.id)
			}))
		)
	};
};
export const actions: Actions = {
	status: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			const status = String(data.get('status')) === 'Diblokir' ? 'Diblokir' : 'Aktif';
			await setCustomerStatus(String(data.get('id')), status, locals.user!.id);
			return { success: true };
		} catch (error) {
			if (error instanceof CustomerError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
