import { deserialize } from '$app/forms';

export async function postRentalAction<T extends Record<string, unknown>>(
	action: string,
	body: FormData,
	failureMessage: string
) {
	try {
		const response = await fetch(action, {
			method: 'POST',
			body,
			headers: { accept: 'application/json' }
		});
		const result = deserialize<T, { message: string }>(await response.text());
		if (result.type === 'success' || result.type === 'redirect') return result;
		if (result.type === 'failure')
			return { type: 'failure' as const, message: result.data?.message ?? failureMessage };
	} catch {
		// A network or response parsing failure must not look like a saved mutation.
	}
	return { type: 'failure' as const, message: failureMessage };
}
