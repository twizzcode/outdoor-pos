import type { PageServerLoad } from './$types';
import { getDashboard } from '#lib/server/services/reports.ts';

export const load: PageServerLoad = async () => ({ dashboard: await getDashboard() });
