import { fail, redirect } from '@sveltejs/kit';
import { isAPIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { safeRedirect } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, '/dashboard');
	return { redirectTo: safeRedirect(url.searchParams.get('redirectTo'), '/dashboard') };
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
			if (isAPIError(error) && (error.statusCode === 400 || error.statusCode === 401))
				return fail(400, { email, message: 'Email atau kata sandi salah' });
			if (isAPIError(error) && error.statusCode === 429)
				return fail(429, { email, message: 'Terlalu banyak percobaan. Coba lagi nanti.' });
			throw error;
		}
		redirect(303, safeRedirect(url.searchParams.get('redirectTo'), '/dashboard'));
	},
	logout: async ({ request }) => {
		await auth.api.signOut({ headers: request.headers });
		redirect(303, '/login');
	}
};
