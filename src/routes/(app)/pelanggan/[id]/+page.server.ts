import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	CustomerError,
	getCustomer,
	getCustomerMetrics,
	getCustomerTransactions,
	setCustomerNotes,
	setCustomerStatus
} from '#lib/server/services/customers.ts';

export const load: PageServerLoad = async ({ params }) => {
	const customer = await getCustomer(params.id);
	if (!customer) error(404, 'Pelanggan tidak ditemukan');
	return {
		customer,
		metrics: await getCustomerMetrics(params.id),
		transactions: await getCustomerTransactions(params.id)
	};
};
export const actions: Actions = {
	status: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await setCustomerStatus(
				params.id,
				String(data.get('status')) as 'Aktif' | 'Diblokir',
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof CustomerError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	notes: async ({ request, params }) => {
		try {
			const notes = (await request.formData()).get('notes');
			if (typeof notes !== 'string') return fail(400, { message: 'Catatan tidak valid' });
			await setCustomerNotes(params.id, notes);
			return { success: true };
		} catch (error) {
			if (error instanceof CustomerError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
