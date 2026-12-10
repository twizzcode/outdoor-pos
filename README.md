# OutdoorPOS

Aplikasi manajemen rental perlengkapan outdoor: inventaris, pelanggan, reservasi, transaksi, pembayaran, pengembalian, perawatan, dashboard, dan laporan. Dibangun dengan SvelteKit, Drizzle ORM, PostgreSQL, dan Better Auth.

## Prasyarat

- Bun
- PostgreSQL 15+

## Konfigurasi lingkungan

Buat `.env` di root proyek (Bun memuatnya otomatis untuk script, SvelteKit memuatnya saat dev/build):

```sh
DATABASE_URL=postgres://postgres:postgres@localhost:5432/outdoorpos
ORIGIN=http://localhost:5173
BETTER_AUTH_SECRET=ganti-dengan-rahasia-acak-panjang
SEED_ADMIN_PASSWORD=ganti-password-admin
```

`ORIGIN` harus sama dengan alamat yang dibuka di browser. `BETTER_AUTH_SECRET` minimal 32 karakter. Pendaftaran publik dinonaktifkan; semua akun yang sudah ada dianggap staf. Tinjau akun lama sebelum memakai database yang sebelumnya mengizinkan pendaftaran publik.

## Migrasi dan seed

```sh
bun run db:migrate
bun run db:seed
```

Seed membuat admin `admin@outdoorpos.id` dengan password dari `SEED_ADMIN_PASSWORD`, ditambah contoh kategori, produk, pelanggan, reservasi, transaksi, pembayaran, pengembalian, dan perawatan.

## Deploy dengan Neon

Gunakan database Neon kosong atau database yang sudah memakai migrasi dari repo ini. `DATABASE_URL` harus menunjuk ke database yang sesuai, bukan sekadar ke proyek Neon yang benar. Skema lama yang masih memakai `products.base_sku` tidak kompatibel; pertahankan database tersebut sampai data selesai dimigrasikan dan diverifikasi.

Atur `DATABASE_URL`, `ORIGIN` (URL HTTPS aplikasi), dan `BETTER_AUTH_SECRET` di lingkungan deployment. Jalankan `bun run db:migrate` pada database target sebelum membuka aplikasi. `db:seed` juga membuat data contoh, jadi gunakan hanya untuk development atau staging. Pendaftaran publik ditutup; siapkan akun staf lewat provisioning terkontrol sebelum membuka production.

## Tes browser pelanggan

Gunakan PostgreSQL development yang sudah dimigrasi dan di-seed, bukan database produksi. Jalankan aplikasi di `localhost:5178`. Dengan `playwright-core` dan Chromium tersedia, jalankan `SEED_ADMIN_PASSWORD=... CHROMIUM_PATH=/path/to/chromium node scripts/smoke-customers.mjs`. Bila paket dipasang di luar repo, set `PLAYWRIGHT_CORE` ke path file entry point-nya. Tes membuat pelanggan di database uji.

## Foto inventaris

Foto opsional saat tambah barang. PNG, JPEG, dan WebP hingga 3 MB dikonversi di server ke WebP (sisi terpanjang maksimal 1600 piksel). Neon menyimpan file di bucket privat `cdn`; PostgreSQL menyimpan key. Detail barang menampilkan foto dengan URL yang berlaku 15 menit.

Jalankan `neon deploy` di branch Neon yang sudah ditautkan, lalu atur `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, dan `AWS_REGION` di environment server Vercel untuk branch yang sama dengan `DATABASE_URL`. Jalankan `bun run db:migrate` sebelum deployment aplikasi. Jangan commit file env.

Jalankan `bun scripts/smoke-cdn.ts` untuk tes konversi lokal atau tambahkan `--live` untuk upload, list, dan download file uji ke bucket `cdn`.

## Reset database development

Reset menghapus schema `public` dan riwayat migrasi di schema `drizzle`. Perintah menolak berjalan saat `NODE_ENV=production` dan butuh konfirmasi eksplisit:

```sh
CONFIRM_DB_RESET=outdoor-pos bun run db:reset
bun run db:seed
```

**Peringatan:** reset bersifat destruktif dan menghapus semua data. Jangan jalankan pada database produksi.

## Menjalankan aplikasi

```sh
bun run dev
```

Buka `http://localhost:5173`, lalu masuk dengan akun admin hasil seed.

## Verifikasi

```sh
bun run test    # test domain murni + schema + service database
bun run check   # svelte-check
bun run lint    # Prettier + ESLint
bun run build   # build produksi
```

Test service database memakai `DATABASE_URL` yang sama; jalankan pada database development, bukan produksi.

## Struktur singkat

- `src/routes/(app)` — halaman terautentikasi dan form action SvelteKit.
- `src/lib/server/services` — logika bisnis dan akses database per domain.
- `src/lib/server/db` — schema Drizzle, koneksi, dan migrasi.
- `scripts` — reset dan seed database.
