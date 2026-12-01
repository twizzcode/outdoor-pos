import type { PageServerLoad } from './$types';
import { listReturns } from '#lib/server/services/returns.ts';

export const load: PageServerLoad = async () => ({ records: await listReturns() });
