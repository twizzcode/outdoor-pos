import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	getReservation,
	ReservationError,
	transitionReservation
} from '#lib/server/services/reservations.ts';
import type { ReservationStatus } from '#lib/reservations/types';
import { convertReservation, TransactionError } from '#lib/server/services/transactions.ts';

export const load: PageServerLoad = async ({ params }) => {
	const reservation = await getReservation(params.id);
	if (!reservation) error(404, 'Reservasi tidak ditemukan');
	return { reservation };
};
export const actions: Actions = {
	status: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await transitionReservation(
				params.id,
				String(data.get('status')) as ReservationStatus,
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof ReservationError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	convert: async ({ params, locals }) => {
		try {
			const transaction = await convertReservation(params.id, locals.user!.id);
			return { success: true, id: transaction.id };
		} catch (error) {
			if (error instanceof TransactionError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
