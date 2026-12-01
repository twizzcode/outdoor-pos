import type { PageServerLoad } from './$types';
import { listMaintenance } from '#lib/server/services/maintenance.ts';

export const load: PageServerLoad = async () => ({ records: await listMaintenance() });
