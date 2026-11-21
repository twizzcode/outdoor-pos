import type { PageServerLoad } from './$types';
import { listReservations } from '#lib/server/services/reservations.ts';

export const load: PageServerLoad = async () => ({ reservations: await listReservations() });
