export function safeRedirect(value: FormDataEntryValue | string | null, fallback: string): string {
	if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//'))
		return fallback;
	try {
		const url = new URL(value, 'http://local');
		return url.origin === 'http://local' &&
			!url.pathname.startsWith('//') &&
			!url.pathname.includes('\\')
			? url.pathname + url.search
			: fallback;
	} catch {
		return fallback;
	}
}
