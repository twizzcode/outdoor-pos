import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cdnFiles, toProductWebp } from '../src/lib/server/product-photos';

const png = await sharp({
	create: { width: 12, height: 8, channels: 3, background: '#15803d' }
})
	.png()
	.toBuffer();
const webp = await toProductWebp(
	new File([new Uint8Array(png)], 'test.png', { type: 'image/png' })
);
assert.equal((await sharp(webp).metadata()).format, 'webp');
await assert.rejects(toProductWebp(new File(['not an image'], 'test.png', { type: 'image/png' })));
console.log('Konversi PNG ke WebP dan penolakan file palsu: lulus');

if (process.argv.includes('--live')) {
	for (const name of [
		'AWS_ENDPOINT_URL_S3',
		'AWS_ACCESS_KEY_ID',
		'AWS_SECRET_ACCESS_KEY',
		'AWS_REGION'
	]) {
		assert.ok(process.env[name], `${name} belum disetel`);
	}
	const files = cdnFiles();
	const prefix = `smoke/${crypto.randomUUID()}/`;
	const text = 'OutdoorPOS: Neon Object Storage cdn berfungsi.';
	const textFile = new File([text], 'proof.txt', { type: 'text/plain' });
	const textKey = prefix + textFile.name;
	const imageKey = prefix + 'proof.webp';
	await files.upload(textKey, textFile, { contentType: textFile.type });
	await files.upload(imageKey, new Uint8Array(webp), { contentType: 'image/webp' });
	const { items } = await files.list({ prefix });
	assert.deepEqual(items.map(({ key }) => key).sort(), [textKey, imageKey]);
	const contents = await (await files.download(textKey)).text();
	assert.equal(contents, text);
	const image = await files.download(imageKey);
	assert.equal(image.contentType, 'image/webp');
	assert.deepEqual(Buffer.from(await image.arrayBuffer()), webp);
	const response = await fetch(await files.url(imageKey, { expiresIn: 60 }));
	assert.equal(response.status, 200);
	assert.deepEqual(Buffer.from(await response.arrayBuffer()), webp);
	console.log(
		'Bucket cdn:',
		items.map(({ key }) => key)
	);
	console.log('Isi proof.txt:', contents);
}
