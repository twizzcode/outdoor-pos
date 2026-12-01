import type { PageServerLoad } from './$types';
import { listProducts } from '#lib/server/services/inventory.ts';

export const load: PageServerLoad = async () => ({ products: await listProducts() });
