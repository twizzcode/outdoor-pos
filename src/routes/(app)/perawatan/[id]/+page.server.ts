import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	getMaintenance,
	MaintenanceError,
	transitionMaintenance,
	updateMaintenance
} from '#lib/server/services/maintenance.ts';
import type { DamageLevel, MaintenanceStatus } from '#lib/maintenance/types';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, '/login');
	const record = await getMaintenance(params.id);
	if (!record) error(404, 'Perawatan tidak ditemukan');
	return { record };
};

function input(id: string, data: FormData) {
	const text = (key: string) => {
		const value = data.get(key);
		if (typeof value !== 'string') throw new MaintenanceError('Data perawatan tidak valid');
		return value.trim();
	};
	return {
		id,
		issue: text('issue'),
		location: text('location'),
		assignee: text('assignee'),
		estimatedCost: Number(text('estimatedCost') || 0),
		actualCost: Number(text('actualCost') || 0),
		actions: text('actions'),
		notes: text('notes'),
		damageLevel: text('damageLevel') as DamageLevel
	};
}
export const actions: Actions = {
	update: async ({ request, params, locals }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			await updateMaintenance(input(params.id, await request.formData()), locals.user.id);
			return { success: true };
		} catch (error) {
			if (error instanceof MaintenanceError) return fail(error.status, { message: error.message });
			throw error;
		}
	},
	status: async ({ request, params, locals }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		try {
			const data = await request.formData();
			await transitionMaintenance(
				params.id,
				String(data.get('status')) as MaintenanceStatus,
				locals.user.id,
				input(params.id, data)
			);
			return { success: true };
		} catch (error) {
			if (error instanceof MaintenanceError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
};
