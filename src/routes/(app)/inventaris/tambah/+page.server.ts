import { fail, redirect } from '@sveltejs/kit';
import { cdnFiles, toProductWebp } from '#lib/server/product-photos.ts';
import type { Actions } from './$types';
import {
	createProduct,
	InventoryError,
	type ProductInput
} from '#lib/server/services/inventory.ts';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Silakan masuk kembali' });
		let uploaded: { files: ReturnType<typeof cdnFiles>; key: string } | undefined;
		try {
			const data = await request.formData();
			const input = JSON.parse(String(data.get('product'))) as ProductInput;
			const photo = data.get('photo');
			if (photo !== null) {
				if (!(photo instanceof File)) return fail(400, { message: 'Foto tidak valid' });
				const webp = await toProductWebp(photo).catch(() => null);
				if (!webp) return fail(400, { message: 'Foto harus PNG, JPEG, atau WebP, maksimal 3 MB' });
				const key = `products/${crypto.randomUUID()}.webp`;
				try {
					const files = cdnFiles();
					await files.upload(key, new Uint8Array(webp), { contentType: 'image/webp' });
					uploaded = { files, key };
				} catch {
					return fail(502, { message: 'Foto gagal diunggah. Coba lagi.' });
				}
			}
			await createProduct(input, locals.user.id, uploaded?.key);
		} catch (error) {
			// ponytail: best-effort cleanup; add reconciliation if orphaned uploads accumulate.
			if (uploaded)
				await uploaded.files
					.delete(uploaded.key)
					.catch(() => console.warn('Pembersihan foto produk gagal'));
			if (error instanceof InventoryError) return fail(error.status, { message: error.message });
			if (error instanceof SyntaxError) return fail(400, { message: 'Data produk tidak valid' });
			throw error;
		}
		redirect(303, '/inventaris');
	}
};
