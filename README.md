# KCT Flare Backend

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/KCTOfficial/kctflare)

API dasar untuk aplikasi mobile publik, lengkap dengan panel admin. Semuanya berjalan sebagai satu Worker di akun Cloudflare Anda.

- **Akun pengguna:** daftar dengan email dan password, verifikasi lewat kode, reset password, dan login Google.
- **Email:** beberapa akun SMTP dan Resend, dengan perpindahan otomatis saat kuota habis atau pengiriman gagal.
- **Panel admin:** pengguna, sesi, provider email, login Google, versi aplikasi, maintenance mode, metrik, dan audit log.

## Yang dibutuhkan

- Akun Cloudflare dengan **Workers Paid**. Batas CPU paket gratis adalah 10 ms per request, dan pemeriksaan password diperkirakan melampauinya.
- Node.js 22.19 atau lebih baru untuk instalasi lewat terminal atau pengembangan lokal.

## Instalasi

### Lewat tombol Deploy to Cloudflare

1. Klik tombol di bagian atas halaman ini. Cloudflare menyalin repositori ini ke akun GitHub atau GitLab Anda.
2. Isi `APP_SECRET` dengan nilai acak, misalnya hasil `openssl rand -base64 48`, lalu simpan salinannya di password manager. API menolak bekerja selama nilainya masih nilai contoh.
3. Biarkan perintah build dan deploy sesuai isian awal. Perintah deploy harus `npm run deploy`, karena perintah itu juga menjalankan migrasi database.
4. Setelah selesai, buka `https://<alamat-worker>/api/v1/health`. Jawabannya harus `{"status":"ok"}`. Lanjutkan segera ke [Login pertama](#login-pertama).

### Lewat terminal

1. Ambil dependensi dan masuk ke Cloudflare:

   ```bash
   npm ci
   npx wrangler login
   ```

2. Buat secret aplikasi di berkas `.secrets.production`, yang diabaikan Git:

   ```bash
   node -e "console.log('APP_SECRET=' + require('crypto').randomBytes(48).toString('base64'))" > .secrets.production
   ```

   Simpan salinannya di password manager. Cloudflare tidak menampilkannya lagi. Jika nilainya berubah, semua orang harus login ulang, dan kredensial email serta token metrik harus diisi lagi.

3. Deploy:

   ```bash
   npm run deploy -- --secrets-file .secrets.production
   ```

   Perintah ini membangun panel, membuat database jika belum ada, menjalankan migrasi, lalu memasang Worker. Alamat API muncul di akhir. Hapus `.secrets.production` setelah berhasil.

4. Buka `https://<alamat-worker>/api/v1/health`. Jawabannya harus `{"status":"ok"}`.

### Jika muncul "Layanan belum siap digunakan"

Biasanya `APP_SECRET` kosong, kurang dari 32 karakter, atau masih berisi nilai contoh. Buka Worker di dashboard Cloudflare, lalu **Settings > Variables and Secrets**, dan isi `APP_SECRET` bertipe **Secret** dengan nilai acak. Atau lewat terminal:

```bash
npx wrangler secret put APP_SECRET --name <nama-worker>
```

Perubahan berlaku tanpa deploy ulang. Jika hanya `/api/v1/health` yang gagal, migrasi database mungkin belum berjalan. Log Worker mencatat penyebab pastinya.

### Lokasi database

Database dibuat di Asia Pasifik, sedekat mungkin menurut Cloudflare. Lokasi hanya bisa dipilih saat database dibuat. Untuk wilayah lain, isi `D1_LOCATION` sebelum deploy pertama dengan `weur`, `eeur`, `apac`, `oc`, `wnam`, atau `enam`.

## Login pertama

Buka `https://<alamat-worker>/admin`, lalu masuk dengan username `admin` dan password `admin123`. Panel langsung meminta password baru.

**Lakukan ini segera setelah deploy.** Password bawaan diketahui umum, jadi orang lain bisa masuk lebih dulu.

Setelah itu, dari panel:

1. Tambahkan provider email dan kirim tes. Pendaftaran lewat email belum berfungsi sebelum ini. Lihat [docs/email.md](docs/email.md).
2. Ganti email akun admin agar password bisa direset lewat email.
3. Bila perlu, aktifkan login Google ([docs/google-login.md](docs/google-login.md)) dan akses metrik.

Jika akses admin hilang, ikuti [docs/admin-recovery.md](docs/admin-recovery.md).

## Biaya

Menurut halaman harga Cloudflare per 31 Desember 2026, Workers Paid minimal USD 5 per bulan per akun dan sudah mencakup:

| Layanan | Termasuk per bulan | Selebihnya |
|---|---|---|
| Request Worker | 10 juta | USD 0,30 per juta |
| Waktu CPU | 30 juta ms | USD 0,02 per juta ms |
| D1, baris dibaca | 25 miliar | USD 0,001 per juta |
| D1, baris ditulis | 50 juta | USD 1,00 per juta |
| Queues | 1 juta operasi | USD 0,40 per juta |
| Analytics Engine, data ditulis | 10 juta | USD 0,25 per juta, belum ditagih |

Panel tidak menambah biaya request untuk berkas tampilannya. Penyimpanan, log, dan biaya Resend atau SMTP dihitung terpisah. Periksa [harga terbaru](https://developers.cloudflare.com/workers/platform/pricing/) sebelum memutuskan.

## Memperbarui

```bash
git pull
npm ci
npm run deploy
```

Secret, pengaturan, dan akun tetap ada. Jika migrasi gagal, deploy berhenti dan versi lama tetap melayani. Jika Worker terhubung ke repositori lewat Workers Builds, pembaruan berjalan setiap kali Anda push ke branch produksinya.

## Kembali ke versi sebelumnya

```bash
npx wrangler rollback
```

Rollback hanya mengganti kode. Database dan secret tidak ikut kembali. Setiap migrasi dibuat agar tetap cocok dengan satu versi sebelumnya, jadi mundurlah satu versi saja.

Untuk memulihkan isi database, pakai D1 Time Travel, yang menjangkau 30 hari ke belakang di Workers Paid. **Semua perubahan setelah waktu itu hilang**, termasuk pendaftaran baru:

```bash
npx wrangler d1 time-travel restore kctflare-db --timestamp "2026-12-31T10:00:00+07:00"
```

Catat bookmark yang ditampilkan perintah itu. Bookmark tersebut dipakai untuk membatalkan pemulihan.

## Menghubungkan aplikasi mobile

Alur login dan sesi dijelaskan di [docs/mobile-auth.md](docs/mobile-auth.md). Dokumen OpenAPI tersedia di `/api/v1/openapi.json`.

## Pengembangan lokal

```bash
npm ci
cp .dev.vars.example .dev.vars   # ganti nilainya, minimal 32 karakter
npm run build
npm run db:migrate:local
npm run dev
```

Buka alamat dari Vite di terminal, lalu tambahkan `/admin`. Kode verifikasi dicetak di terminal, tanpa mengirim email.

| Perintah | Kegunaan |
|---|---|
| `npm run dev:admin` | Panel dengan data contoh, tanpa API |
| `npm run lint` | Pemeriksaan kode |
| `npm run typecheck` | Pemeriksaan tipe |
| `npm test` | Test API di runtime Workers |
| `npm run test:e2e` | Test panel di browser. Memakai Microsoft Edge; isi `PLAYWRIGHT_CHANNEL=chrome` untuk Chrome |
| `npm run db:generate` | Membuat migrasi setelah `src/db/schema.ts` berubah |

GitHub Actions menjalankan pemeriksaan yang sama, ditambah pencarian secret di seluruh riwayat Git.
