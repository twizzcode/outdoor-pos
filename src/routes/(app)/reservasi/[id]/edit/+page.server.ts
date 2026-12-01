import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	getReservation,
	getReservationFormData,
	ReservationError,
	type ReservationInput,
	updateReservation
} from '#lib/server/services/reservations.ts';

export const load: PageServerLoad = async ({ params }) => {
	const reservation = await getReservation(params.id);
	if (!reservation) error(404, 'Reservasi tidak ditemukan');
	if (['Dikonversi', 'Dibatalkan'].includes(reservation.status))
		error(409, 'Reservasi tidak dapat diubah');
	return { reservation, ...(await getReservationFormData()) };
};
export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await updateReservation(
				params.id,
				JSON.parse(String(data.get('reservation'))) as ReservationInput,
				locals.user!.id
			);
		} catch (error) {
			if (error instanceof ReservationError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data reservasi tidak valid' });
			throw error;
		}
		redirect(303, `/reservasi/${params.id}`);
	}
};
