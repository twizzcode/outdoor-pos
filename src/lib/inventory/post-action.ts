import { deserialize } from '$app/forms';

export async function postAction(action: string, body: FormData = new FormData()) {
	const response = await fetch(action, {
		method: 'POST',
		body,
		headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	const result = deserialize<Record<string, never>, { message: string }>(await response.text());
	if (result.type === 'failure') throw new Error(result.data?.message ?? 'Data tidak valid');
	if (result.type === 'error') throw new Error('Permintaan gagal. Coba lagi.');
	return result;
}
