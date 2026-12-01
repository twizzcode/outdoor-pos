import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-call';
import { auth } from '#lib/server/auth.ts';
import { safeRedirect } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/dashboard');
};

export const actions: Actions = {
	login: async ({ request, url }) => {
		const data = await request.formData();
		const email = String(data.get('email') ?? '').trim();
		const password = String(data.get('password') ?? '');
		if (!email || !password)
			return fail(400, { email, message: 'Email dan kata sandi wajib diisi' });
		try {
			await auth.api.signInEmail({ body: { email, password } });
		} catch (error) {
			if (error instanceof APIError)
				return fail(400, { email, message: 'Email atau kata sandi salah' });
			throw error;
		}
		redirect(303, safeRedirect(url.searchParams.get('redirectTo'), '/dashboard'));
	},
	logout: async ({ request }) => {
		await auth.api.signOut({ headers: request.headers });
		redirect(303, '/login');
	}
};
