import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function smoke() {
	const base = 'http://localhost:5178';
	assert.ok(process.env.SEED_ADMIN_PASSWORD, 'Set SEED_ADMIN_PASSWORD to the local seed password');
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
	try {
		const page = await browser.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(`${base}/pelanggan/tambah`, { waitUntil: 'domcontentloaded' });
		assert.equal(new URL(page.url()).pathname, '/login');
		await page.locator('[name=email]').fill('admin@outdoorpos.id');
		await page.locator('[name=password]').fill(process.env.SEED_ADMIN_PASSWORD);
		const button = (name) => page.getByRole('button', { name, exact: true });
		await button('Masuk').click();
		await page.waitForURL('**/pelanggan/tambah', { waitUntil: 'domcontentloaded' });
		await page.waitForLoadState('networkidle');
		const name = `Audit pelanggan ${Date.now()}`;
		await page.locator('#customer-name').fill(name);
		await page.locator('#customer-phone').fill('+62 812-3456-7890');
		await page.locator('#customer-address').fill('Alamat audit');
		await button('Tambah pelanggan').click();
		await page.waitForURL('**/pelanggan');
		await page.getByRole('table').getByRole('link', { name, exact: true }).click();
		await page.waitForURL(/\/pelanggan\/[a-f0-9-]+$/);
		const detail = page.url();
		await page.getByRole('link', { name: 'Edit', exact: true }).click();
		await page.waitForURL('**/edit', { waitUntil: 'domcontentloaded' });
		await page.waitForLoadState('networkidle');
		await page.locator('#customer-name').fill(`${name} edit`);
		await button('Simpan perubahan').click();
		await page.waitForURL(detail);
		await page.getByRole('heading', { name: `${name} edit` }).waitFor();
		const notes = page.getByPlaceholder('Belum ada catatan pelanggan...');
		await notes.fill('Catatan audit');
		await button('Simpan').click();
		await page.getByText('Catatan pelanggan diperbarui', { exact: true }).waitFor();
		await button('Blokir').click();
		await button('Konfirmasi').click();
		await button('Buka blokir').waitFor();
		await page.reload({ waitUntil: 'domcontentloaded' });
		assert.equal(await notes.inputValue(), 'Catatan audit');
		await page.waitForLoadState('networkidle');
		await button('Buka blokir').click();
		await button('Konfirmasi').click();
		await button('Blokir').waitFor();
		await page.getByRole('link', { name: 'Buat penyewaan', exact: true }).first().click();
		await page.waitForURL('**/transaksi/baru?customerId=*');
		assert.equal(
			await page.locator('#customer').inputValue(),
			new URL(detail).pathname.split('/').pop()
		);
		assert.deepEqual(errors, []);
		console.log('Chromium: tambah, edit, catatan, blokir dan buka blokir pelanggan lulus.');
	} finally {
		await browser.close();
	}
}

smoke().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
