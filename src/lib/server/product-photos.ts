import sharp from 'sharp';
import { Files } from 'files-sdk';
import { neon } from 'files-sdk/neon';

export function cdnFiles() {
	return new Files({ adapter: neon({ bucket: 'cdn' }) });
}

export class ProductPhotoError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

export async function withProductPhoto<T>(
	photo: FormDataEntryValue | null,
	save: (key?: string) => Promise<T>
) {
	if (photo === null || (photo instanceof File && !photo.name && !photo.size)) return save();
	if (!(photo instanceof File)) throw new ProductPhotoError('Foto tidak valid');
	const webp = await toProductWebp(photo).catch(() => null);
	if (!webp) throw new ProductPhotoError('Foto harus PNG, JPEG, atau WebP, maksimal 3 MB');
	const key = `products/${crypto.randomUUID()}.webp`;
	try {
		await cdnFiles().upload(key, new Uint8Array(webp), { contentType: 'image/webp' });
	} catch {
		throw new ProductPhotoError('Foto gagal diunggah. Coba lagi.', 502);
	}
	try {
		return await save(key);
	} catch (error) {
		await deleteProductPhoto(key);
		throw error;
	}
}

// ponytail: best-effort cleanup; add reconciliation if orphaned uploads accumulate.
export async function deleteProductPhoto(key: string) {
	try {
		await cdnFiles().delete(key);
	} catch {
		console.warn('Pembersihan foto produk gagal');
	}
}

export async function productPhotoUrl(key?: string | null) {
	if (!key) return null;
	try {
		return await cdnFiles().url(key, { expiresIn: 900 });
	} catch {
		console.warn('URL foto produk gagal dibuat');
		return null;
	}
}

export async function toProductWebp(file: File) {
	if (file.size === 0 || file.size > 3 * 1024 * 1024) throw new Error('Ukuran foto tidak valid');
	const bytes = Buffer.from(await file.arrayBuffer());
	const jpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
	const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
	const webp =
		bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
	if (!jpeg && !png && !webp) throw new Error('Format foto tidak didukung');
	return sharp(bytes, { autoOrient: true, limitInputPixels: 25_000_000 })
		.resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
		.webp({ quality: 82 })
		.toBuffer();
}
