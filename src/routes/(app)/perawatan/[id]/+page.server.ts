import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	getMaintenance,
	MaintenanceError,
	transitionMaintenance,
	updateMaintenance
} from '#lib/server/services/maintenance.ts';
import type { MaintenanceStatus } from '#lib/maintenance/types';

export const load: PageServerLoad = async ({ params }) => {
	const record = await getMaintenance(params.id);
	if (!record) error(404, 'Perawatan tidak ditemukan');
	return { record };
};
export const actions: Actions = {
	update: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await updateMaintenance(
				{
					id: params.id,
					issue: String(data.get('issue')),
					location: String(data.get('location')),
					assignee: String(data.get('assignee')),
					estimatedCost: Number(data.get('estimatedCost')),
					actualCost: Number(data.get('actualCost')),
					actions: String(data.get('actions')),
					notes: String(data.get('notes'))
				},
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof MaintenanceError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	status: async ({ request, params, locals }) => {
		try {
			const data = await request.formData();
			await transitionMaintenance(
				params.id,
				String(data.get('status')) as MaintenanceStatus,
				locals.user!.id
			);
			return { success: true };
		} catch (error) {
			if (error instanceof MaintenanceError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
