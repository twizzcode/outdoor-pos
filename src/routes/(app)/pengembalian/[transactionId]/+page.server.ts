import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	finalizeReturn,
	getReturn,
	ReturnError,
	saveInspections
} from '#lib/server/services/returns.ts';

export const load: PageServerLoad = async ({ params }) => {
	const record = await getReturn(params.transactionId);
	if (!record) error(404, 'Transaksi tidak ditemukan');
	return { record };
};
export const actions: Actions = {
	inspect: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			const [inspection] = await saveInspections(
				{ transactionId: params.transactionId, rows: JSON.parse(String(data.get('rows'))) },
				locals.user!.id
			);
			return { success: true, id: inspection.id };
		} catch (error) {
			if (error instanceof ReturnError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError)
				return fail(400, { message: 'Data pemeriksaan tidak valid' });
			throw error;
		}
	},
	finalize: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await finalizeReturn(
				{
					transactionId: params.transactionId,
					actualReturnDate: String(data.get('actualReturnDate')),
					manualFee: Number(data.get('manualFee')),
					manualFeeReason: String(data.get('manualFeeReason') ?? ''),
					notes: String(data.get('notes') ?? ''),
					paymentMethod: String(data.get('paymentMethod') ?? '')
				},
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof ReturnError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
