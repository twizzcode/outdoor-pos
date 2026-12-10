import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	createTransaction,
	getTransactionFormData,
	TransactionError,
	type TransactionInput
} from '#lib/server/services/transactions.ts';

export const load: PageServerLoad = async ({ url }) => {
	const data = await getTransactionFormData();
	const customerId = url.searchParams.get('customerId');
	return {
		...data,
		customerId: data.customers.find((customer) => customer.id === customerId)?.id ?? ''
	};
};
export const actions: Actions = {
	default: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			const input = JSON.parse(String(data.get('transaction'))) as TransactionInput;
			const transaction = await createTransaction(input, locals.user!.id, Number(data.get('paid')));
			return { success: true, id: transaction.id };
		} catch (error) {
			if (error instanceof TransactionError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data transaksi tidak valid' });
			throw error;
		}
	}
};
