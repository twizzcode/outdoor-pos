import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const base = process.env.BASE_URL || 'http://localhost:5178';
const email = process.env.SEED_ADMIN_EMAIL || 'admin@outdoorpos.id';
const password = process.env.SEED_ADMIN_PASSWORD;

function date(offsetDays) {
	const value = new Date();
	value.setDate(value.getDate() + offsetDays);
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(value);
}

async function run() {
	assert.ok(password, 'Set SEED_ADMIN_PASSWORD to the local seed password');
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
	try {
		const page = await browser.newPage();
		page.setDefaultTimeout(30000);
		async function open(path) {
			await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
			await page.waitForLoadState('networkidle');
		}
		async function reload() {
			await page.reload({ waitUntil: 'domcontentloaded' });
			await page.waitForLoadState('networkidle');
		}
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const button = (name) => page.getByRole('button', { name, exact: true });
		const toast = (text) =>
			page.locator('[data-sonner-toast]').getByText(text, { exact: true }).first();
		const stamp = Date.now();

		await open('/login');
		await page.locator('[name=email]').fill(email);
		await page.locator('[name=password]').fill(password);
		await button('Masuk').click();
		await page.waitForURL((url) => !url.pathname.startsWith('/login'));

		// Pelanggan
		const customerName = `Pelanggan Audit ${stamp}`;
		await open('/pelanggan/tambah');
		await page.locator('#customer-name').fill(customerName);
		await page.locator('#customer-phone').fill('+62 812-3456-7890');
		await page.locator('#customer-address').fill('Jl. Audit 1');
		await button('Tambah pelanggan').click();
		await page.waitForURL('**/pelanggan');
		await page.getByRole('table').getByRole('link', { name: customerName, exact: true }).click();
		await page.waitForURL(/\/pelanggan\/[a-f0-9-]+$/);
		const customerId = page.url().split('/').pop();
		console.log('1. Pelanggan: tambah dan buka detail lulus');

		// Produk dengan kode unit
		const unitProduct = `Tenda Audit ${stamp}`;
		const unitSku = `TND-${String(stamp).slice(-6)}`;
		const unitPrefix = `TND-${String(stamp).slice(-5)}-`;
		await open('/inventaris/tambah');
		await page.locator('#name').fill(unitProduct);
		await page.locator('#sku').fill(unitSku);
		await page.locator('#category').selectOption('Tenda');
		await page.locator('input[value=unit]').check();
		await button('Lanjutkan').click();
		await page.locator('#package-0').fill('120000');
		await page.locator('#extra-0').fill('15000');
		await page.locator('#variant-sku-0').fill(`${unitSku}-01`);
		await button('Lanjutkan').click();
		await page.locator('#prefix').fill(unitPrefix);
		await page.locator('#unit-count').fill('2');
		await page.locator('#location').fill('Rak Audit');
		await button('Generate').click();
		const firstUnitCode = page.getByRole('textbox', { name: 'Kode unit 1', exact: true });
		await firstUnitCode.waitFor();
		assert.equal(await firstUnitCode.inputValue(), `${unitPrefix}001`);
		assert.equal(
			await page.getByRole('textbox', { name: 'Kode unit 2', exact: true }).inputValue(),
			`${unitPrefix}002`
		);
		await button('Lanjutkan').click();
		await button('Simpan barang').click();
		await page.waitForURL('**/inventaris');
		await page.getByRole('table').getByText(unitProduct, { exact: true }).click();
		await page.waitForURL(/\/inventaris\/[a-f0-9-]+$/);
		const unitProductUrl = page.url();
		await page.getByRole('heading', { name: unitProduct }).waitFor();
		await page.getByRole('button', { name: /^Unit \(/ }).click();
		await page.getByText(`${unitPrefix}001`, { exact: true }).waitFor();
		await page.getByText(`${unitPrefix}002`, { exact: true }).waitFor();
		await page.getByRole('button', { name: 'Tambah unit', exact: true }).first().click();
		await page.locator('#unit-add-code').fill(`${unitPrefix}003`);
		await page.locator('#unit-add-location').fill('Rak Audit');
		await button('Simpan unit').click();
		await toast('Unit ditambahkan').waitFor();
		await reload();
		await page.getByRole('button', { name: /^Unit \(/ }).click();
		await page.getByText(`${unitPrefix}003`, { exact: true }).waitFor();
		await page.getByRole('link', { name: 'Edit barang', exact: true }).click();
		await page.waitForURL('**/edit');
		await page.locator('#edit-name').fill(`${unitProduct} v2`);
		await button('Simpan perubahan').first().click();
		await page.waitForURL(unitProductUrl);
		await page.getByRole('heading', { name: `${unitProduct} v2` }).waitFor();
		console.log('2. Inventaris unit: buat, tambah unit, edit lulus');

		// Produk dengan jumlah stok
		const stockProduct = `Matras Audit ${stamp}`;
		const stockSku = `MTR-${String(stamp).slice(-6)}`;
		await open('/inventaris/tambah');
		await page.locator('#name').fill(stockProduct);
		await page.locator('#sku').fill(stockSku);
		await page.locator('#category').selectOption('Perlengkapan Tidur');
		await button('Lanjutkan').click();
		await page.locator('#package-0').fill('50000');
		await page.locator('#extra-0').fill('10000');
		await page.locator('#variant-sku-0').fill(`${stockSku}-01`);
		await button('Lanjutkan').click();
		await page.locator('#stock-0').fill('3');
		await button('Lanjutkan').click();
		await button('Simpan barang').click();
		await page.waitForURL('**/inventaris');
		await page.getByRole('table').getByText(stockProduct, { exact: true }).click();
		await page.waitForURL(/\/inventaris\/[a-f0-9-]+$/);
		await button('Sesuaikan stok').click();
		await page.locator('#adjustment-amount').fill('2');
		await page.locator('#adjustment-reason').fill('Pembelian audit');
		await button('Simpan penyesuaian').click();
		await toast('Stok berhasil disesuaikan').waitFor();
		await reload();
		await page.getByRole('table').getByText('5 / 5', { exact: true }).waitFor();
		await button('Aksi lainnya').click();
		await page.getByRole('menuitem', { name: 'Arsipkan produk', exact: true }).click();
		await button('Arsipkan produk').click();
		await page.waitForURL('**/inventaris');
		await toast('Produk diarsipkan').waitFor();
		assert.equal(await page.getByRole('table').getByText(stockProduct, { exact: true }).count(), 0);
		console.log('3. Inventaris jumlah: buat, penyesuaian stok, arsip lulus');

		// Reservasi sampai transaksi
		await open('/reservasi/tambah');
		await page.locator('#reservation-customer').selectOption(customerId);
		await page.locator('#reservation-start').fill(date(0));
		await page.locator('#reservation-return').fill(date(2));
		await page
			.locator('article')
			.filter({ hasText: unitProduct })
			.getByRole('button')
			.first()
			.click();
		await button('Buat reservasi').click();
		await page.waitForURL('**/reservasi');
		await page.getByRole('tab', { name: 'Daftar', exact: true }).click();
		await page.getByRole('table').getByText(customerName, { exact: true }).first().click();
		await page.waitForURL(/\/reservasi\/[a-f0-9-]+$/);
		await button('Konfirmasi').click();
		await toast('Reservasi dikonfirmasi').waitFor();
		await button('Siapkan barang').click();
		await toast('Barang ditandai siap diambil').waitFor();
		await button('Buat transaksi').click();
		await button('Lanjutkan').click();
		await page.waitForURL(/\/transaksi\/[a-f0-9-]+$/);
		const transactionUrl = page.url();
		await page.locator('select[multiple]').first().selectOption({ index: 0 });
		await button('Simpan alokasi unit').click();
		await toast('Unit fisik dialokasikan').waitFor();
		await button('Ubah status').click();
		await toast('Status diubah menjadi Sedang disewa').waitFor();
		await page.getByLabel('Jenis pembayaran').selectOption('rental');
		await page.getByLabel('Metode pembayaran').selectOption('Tunai');
		await page.getByLabel('Jumlah pembayaran').fill('120000');
		await button('Catat pembayaran').click();
		await toast('Pembayaran dicatat').waitFor();
		await page.getByLabel('Jenis pembayaran').selectOption('deposit');
		await page.getByLabel('Jumlah pembayaran').fill('100000');
		await button('Catat pembayaran').click();
		await toast('Pembayaran dicatat').waitFor();
		await reload();
		await page
			.getByText(/Lunas · Tunai/)
			.first()
			.waitFor();
		console.log('4. Reservasi: buat, konfirmasi, siap, konversi, alokasi unit, pembayaran lulus');

		// Pengembalian dengan kerusakan
		await page.getByRole('link', { name: 'Catat pengembalian', exact: true }).click();
		await page.waitForURL(/\/pengembalian\/[a-f0-9-]+$/);
		await page.locator('#condition-0').selectOption('Rusak ringan');
		await page.locator('#damage-0').fill('20000');
		await page.locator('#notes-0').fill('Audit: tali penyekat sobek');
		await button('Simpan pemeriksaan').click();
		await toast('Pemeriksaan barang disimpan').waitFor();
		await button('Tinjau dan selesaikan').click();
		await button('Selesaikan pengembalian').click();
		await toast('Pengembalian berhasil diselesaikan').waitFor();
		await open(new URL(transactionUrl).pathname);
		await page.getByText('Selesai', { exact: true }).first().waitFor();
		console.log('5. Pengembalian: pemeriksaan rusak, finalisasi, transaksi selesai lulus');

		// Perawatan
		await open('/perawatan');
		await page.getByRole('table').getByText(`${unitPrefix}001`, { exact: true }).click();
		await page.waitForURL(/\/perawatan\/[a-f0-9-]+$/);
		await page.locator('#assignee').fill('Teknisi Audit');
		await page.locator('#actions').fill('Perbaikan audit');
		await button('Mulai pekerjaan').click();
		await toast('Data perawatan diperbarui').waitFor();
		await button('Selesai dan kembalikan stok').click();
		await toast('Perawatan selesai. Stok dikembalikan ke inventaris.').waitFor();
		await open(new URL(unitProductUrl).pathname);
		await page.getByRole('button', { name: /^Unit \(/ }).click();
		const repairedUnit = page
			.locator('button')
			.filter({ hasText: `${unitPrefix}001` })
			.first();
		assert.match(await repairedUnit.innerText(), /Baik/);
		console.log('6. Perawatan: mulai, selesai, unit kembali baik lulus');

		// Dashboard
		await open('/dashboard');
		await page.getByRole('heading', { name: 'Selamat datang kembali', exact: true }).waitFor();
		await page.getByLabel('Ringkasan inventaris').waitFor();
		await page.getByText('Perawatan Selesai', { exact: true }).first().waitFor();
		console.log('7. Dashboard memuat data terbaru lulus');

		// Laporan dan ekspor
		await open('/laporan?period=7%20hari');
		await page.getByRole('heading', { name: 'Laporan', exact: true }).waitFor();
		const response = await page.request.get(`${base}/laporan/export?period=7%20hari`);
		assert.equal(response.status(), 200);
		assert.match(response.headers()['content-type'] || '', /text\/csv/);
		const csv = await response.text();
		assert.ok(csv.length > 0);
		assert.ok(csv.includes('Pendapatan'));
		assert.ok(csv.includes(unitProduct));
		console.log('8. Laporan: periode, CSV terunduh dan berisi transaksi lulus');

		assert.deepEqual(errors, []);
		console.log('Audit alur utama selesai tanpa error halaman.');
	} finally {
		await browser.close();
	}
}

run().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
