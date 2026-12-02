import sharp from 'sharp';
import { Files } from 'files-sdk';
import { neon } from 'files-sdk/neon';

export function cdnFiles() {
	return new Files({ adapter: neon({ bucket: 'cdn' }) });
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
