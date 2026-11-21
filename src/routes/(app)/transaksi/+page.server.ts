import type { PageServerLoad } from './$types';
import { listTransactions } from '#lib/server/services/transactions.ts';

export const load: PageServerLoad = async () => ({ transactions: await listTransactions() });
