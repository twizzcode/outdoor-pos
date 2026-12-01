import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	assignUnits,
	getAssignableUnits,
	getTransaction,
	recordPayment,
	TransactionError,
	transitionTransaction
} from '#lib/server/services/transactions.ts';
import type { TransactionStatus } from '#lib/transactions/types';

export const load: PageServerLoad = async ({ params }) => {
	const transaction = await getTransaction(params.id);
	if (!transaction) error(404, 'Transaksi tidak ditemukan');
	return { transaction, units: await getAssignableUnits(params.id) };
};
export const actions: Actions = {
	status: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await transitionTransaction(
				params.id,
				String(data.get('status')) as TransactionStatus,
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof TransactionError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	units: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			const assignments = JSON.parse(String(data.get('assignments'))) as {
				variantId: string;
				unitIds: string[];
			}[];
			await assignUnits(params.id, assignments, locals.user!.id);
			return { success: true };
		} catch (error) {
			if (error instanceof TransactionError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Alokasi unit tidak valid' });
			throw error;
		}
	},
	payment: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await recordPayment(
				{
					transactionId: params.id,
					amount: Number(data.get('amount')),
					method: String(data.get('method')),
					kind: String(data.get('kind')) as 'rental' | 'deposit' | 'charge' | 'adjustment'
				},
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof TransactionError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
