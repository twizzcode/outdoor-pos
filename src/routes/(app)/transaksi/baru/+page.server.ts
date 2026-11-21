import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	createTransaction,
	getTransactionFormData,
	recordPayment,
	TransactionError,
	type TransactionInput
} from '#lib/server/services/transactions.ts';

export const load: PageServerLoad = async () => getTransactionFormData();
export const actions: Actions = {
	default: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			const input = JSON.parse(String(data.get('transaction'))) as TransactionInput;
			const transaction = await createTransaction(input, locals.user!.id);
			const paid = Number(data.get('paid'));
			if (paid > 0)
				await recordPayment(
					{
						transactionId: transaction.id,
						amount: paid,
						method: input.paymentMethod,
						kind: 'rental'
					},
					locals.user!.id
				);
			if (input.deposit > 0)
				await recordPayment(
					{
						transactionId: transaction.id,
						amount: input.deposit,
						method: input.paymentMethod,
						kind: 'deposit'
					},
					locals.user!.id
				);
			return { success: true, id: transaction.id };
		} catch (error) {
			if (error instanceof TransactionError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data transaksi tidak valid' });
			throw error;
		}
	}
};
