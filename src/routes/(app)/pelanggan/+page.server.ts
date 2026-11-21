import type { PageServerLoad } from './$types';
import { getCustomerMetrics, listCustomers } from '#lib/server/services/customers.ts';

export const load: PageServerLoad = async () => {
	const customers = await listCustomers();
	return {
		customers: await Promise.all(
			customers.map(async (customer) => ({
				...customer,
				metrics: await getCustomerMetrics(customer.id)
			}))
		)
	};
};
