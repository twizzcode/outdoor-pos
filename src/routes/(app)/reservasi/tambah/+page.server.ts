import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	createReservation,
	getReservationFormData,
	ReservationError,
	type ReservationInput
} from '#lib/server/services/reservations.ts';

export const load: PageServerLoad = async () => getReservationFormData();
export const actions: Actions = {
	default: async ({ request, locals }) => {
		try {
			const data = await request.formData();
			await createReservation(
				JSON.parse(String(data.get('reservation'))) as ReservationInput,
				locals.user!.id
			);
		} catch (error) {
			if (error instanceof ReservationError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data reservasi tidak valid' });
			throw error;
		}
		redirect(303, '/reservasi');
	}
};
