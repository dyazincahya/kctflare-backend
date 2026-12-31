# Tasks

## 1. Setup dan spike

- [x] 1.1 Buat project TypeScript strict dengan Hono, Vite, Vue 3, Drizzle, Wrangler, dan Vitest untuk Workers; verifikasi typecheck, build, dan satu test di runtime Workers lulus
- [ ] 1.2 Spike hash scrypt `node:crypto` di Worker yang ter-deploy; catat CPU median dan p95 di `docs/spikes.md` dan tentukan apakah Workers Paid wajib
- [x] 1.3 Spike Better Auth dengan Drizzle D1, bearer, username, dan Google ID token tanpa client secret; verifikasi sesi dibuat dan dicabut, lalu catat hasilnya
- [ ] 1.4 Spike `worker-mailer` ke SMTP nyata di port 465 dan 587; verifikasi email diterima dan catat pemetaan error-nya
- [ ] 1.5 Spike tombol deploy dari repositori publik percobaan, dengan persetujuan pemilik; verifikasi D1, kedua queue, dan urutan migrasi pada deploy pertama serta kedua
- [ ] 1.6 Sesuaikan design.md dengan hasil spike; verifikasi tidak ada keputusan yang bertentangan dengan `docs/spikes.md`

Ditunda atas permintaan pemilik (28 Desember 2026): 1.2, 1.4, dan 1.5. Task 1.6 menunggu ketiganya.

## 2. Fondasi API

- [x] 2.1 Implementasikan validasi environment, turunan kunci HKDF, dan enkripsi AES-GCM; verifikasi test menolak secret contoh, ciphertext yang diubah, dan konteks baris yang salah
- [x] 2.2 Implementasikan request ID, format error, log terstruktur dengan redaksi, dan 404 API; verifikasi test tidak menemukan stack trace atau secret di respons
- [x] 2.3 Implementasikan validasi Zod dan OpenAPI; verifikasi dokumen memuat semua route `/api/v1`
- [x] 2.4 Implementasikan rate limit umum dan health check; verifikasi test untuk 429, 200, dan 503
- [x] 2.5 Buat schema dan migrasi awal; verifikasi migrasi berjalan pada database kosong dan aman dijalankan ulang

## 3. Autentikasi pengguna

- [x] 3.1 Integrasikan Better Auth dengan hash default dan test yang memastikan bundle memakai scrypt native, serta blokir `/api/auth/admin/*`; verifikasi test pendaftaran, login, dan pemblokiran path
- [x] 3.2 Implementasikan OTP verifikasi dan reset dengan pengirim email tiruan; verifikasi masa berlaku, batas percobaan, dan respons yang tidak membocorkan akun
- [x] 3.3 Implementasikan rate limit auth berbasis D1; verifikasi batas tetap berlaku pada instance terpisah
- [x] 3.4 Implementasikan profil, daftar sesi, logout, dan penghapusan akun; verifikasi sesi yang dicabut ditolak pada request berikutnya
- [x] 3.5 Dokumentasikan alur auth mobile dan penyimpanan token di `docs/mobile-auth.md`; verifikasi contoh request berjalan pada server lokal

## 4. Akses admin dan audit

- [x] 4.1 Tambahkan migrasi seed `admin` / `admin123`; verifikasi login pertama berhasil dan migrasi ulang tidak mengubah atau membuat ulang akun
- [x] 4.2 Implementasikan middleware sesi, role, ganti password wajib, dan pemeriksaan origin; verifikasi test setiap route admin untuk 401, 403, dan password default
- [x] 4.3 Implementasikan penggantian password, username, dan email admin; verifikasi password default ditolak dan sesi lain dicabut
- [x] 4.4 Batasi login username ke role admin; verifikasi akun `user` menerima error kredensial umum
- [x] 4.5 Implementasikan audit log, API baca, dan cron retensi; verifikasi filter, redaksi, dan penghapusan entri lebih dari 365 hari
- [x] 4.6 Buat skrip pemulihan admin dan dokumentasinya; verifikasi akses pulih pada database lokal

## 5. Pengelolaan pengguna

- [x] 5.1 Implementasikan daftar, pencarian, filter, pembuatan, dan perubahan role; verifikasi test paginasi dan audit
- [x] 5.2 Implementasikan blokir dan pencabutan sesi; verifikasi token lama ditolak dan API tidak mengembalikan token
- [x] 5.3 Lindungi admin aktif terakhir pada semua jalur, termasuk hapus akun sendiri; verifikasi test termasuk request bersamaan

## 6. Pengiriman email

- [x] 6.1 Implementasikan CRUD akun SMTP dan Resend dengan kredensial terenkripsi; verifikasi kredensial tidak muncul di API, log, atau audit
- [x] 6.2 Implementasikan adapter Resend; verifikasi test pemetaan kuota harian, kuota bulanan, batas laju, dan error lain
- [ ] 6.3 Implementasikan klien dan adapter SMTP dengan TLS wajib; verifikasi penolakan login tanpa TLS, penolakan CR/LF, pemetaan error dengan server tiruan, dan pengiriman nyata
- [x] 6.4 Implementasikan pemilihan provider, pencadangan kuota atomik, jeda, dan failover; verifikasi test setiap baris tabel keputusan di design.md
- [x] 6.5 Implementasikan pengecualian semua akun Resend saat kuota habis; verifikasi test dengan dua akun Resend dan satu SMTP
- [x] 6.6 Implementasikan producer, consumer, klaim idempoten, retry, dan dead-letter queue; verifikasi tugas ganda hanya mengirim sekali
- [x] 6.7 Hubungkan OTP ke email dan tambahkan email percobaan serta riwayat; verifikasi alur pendaftaran lengkap dan riwayat tanpa OTP
- [x] 6.8 Dokumentasikan pengaturan SMTP, Resend, SPF, DKIM, dan aturan multi-akun di `docs/email.md`; verifikasi langkahnya sesuai field panel

## 7. Pengaturan aplikasi

- [x] 7.1 Implementasikan pengaturan Google dan daftar metode login publik; verifikasi perubahan berlaku dalam 60 detik dan sesi lama bertahan
- [x] 7.2 Implementasikan verifikasi Google ID token dan penggabungan akun; verifikasi test audience salah, provider nonaktif, dan email belum terverifikasi
- [x] 7.3 Implementasikan app config dan maintenance mode; verifikasi 503 pada `/api/v1` serta pengecualian config, health check, dan panel
- [ ] 7.4 Dokumentasikan pembuatan client ID Google di `docs/google-login.md`; verifikasi login dari klien percobaan

## 8. Monitoring

- [x] 8.1 Tulis metrik request ke Analytics Engine; verifikasi pola route tercatat tanpa ID dan kegagalan tidak memengaruhi respons
- [x] 8.2 Implementasikan pengaturan akses dan query metrik; verifikasi test sampling, rentang waktu, error API, dan kredensial kosong
- [x] 8.3 Implementasikan ringkasan pengguna dan email; verifikasi ringkasan tetap tampil tanpa kredensial metrik

## 9. Panel admin

Panel memakai API asli di semua build selain `--mode sample`, yang menampilkan data contoh dari `admin/src/api/mock.ts` untuk memeriksa tampilan. `e2e/backend.spec.ts` menguji build produksi terhadap Worker dan D1 lokal.

- [x] 9.1 Buat token tema KCT di atas Primer, komponen dasar Vue, kerangka SPA, login, dan halaman wajib ganti password; verifikasi kontras teks minimal 4,5:1 di tema terang dan gelap serta test browser dari login default sampai dashboard
- [x] 9.2 Buat halaman dashboard, user, sesi, dan audit log; verifikasi test browser untuk memblokir pengguna
- [x] 9.3 Buat halaman provider email dengan urutan prioritas, kuota, status, tes, dan riwayat; verifikasi test browser menambah dan mengurutkan akun
- [x] 9.4 Buat halaman Google, app config, metrik, dan akun admin; verifikasi perubahan tersimpan dan secret tidak ditampilkan
- [x] 9.5 Tambahkan state kosong, loading, error, peringatan konfigurasi, dan header CSP; verifikasi navigasi keyboard, layar ponsel, dan tidak ada pelanggaran CSP

## 10. Deploy satu klik dan verifikasi akhir

Bagian lokal 10.1 dan 10.3 sudah dibuat (31 Desember 2026): script deploy diuji terhadap API Cloudflare tiruan, dan langkah pengembangan di README dijalankan pada salinan bersih. Keduanya tetap terbuka sampai diverifikasi pada akun Cloudflare percobaan. Isian untuk 10.5 ada di `docs/release-checklist.md`.

CI (10.2) lulus di GitHub pada 31 Desember 2026, pada commit pertama. Tombol deploy (10.4) sudah terpasang di README, tetapi instalasi lewat tombol belum dicoba.

- [ ] 10.1 Lengkapi konfigurasi Wrangler, script deploy, `.dev.vars.example`, dan deskripsi secret; verifikasi deploy pertama dan ulang pada akun percobaan
- [x] 10.2 Tambahkan CI untuk typecheck, lint, test, build, dan secret scanning; verifikasi semua pemeriksaan lulus
- [ ] 10.3 Tulis README untuk instalasi, login pertama, biaya, region D1, upgrade, dan rollback; verifikasi langkahnya pada instalasi bersih
- [ ] 10.4 Setelah pemilik menentukan repositori publik, pasang URL tombol deploy; verifikasi instalasi lewat tombol menghasilkan health check 200 dan login admin
- [ ] 10.5 Jalankan verifikasi menyeluruh pada instalasi tersebut: daftar, OTP, login, Google, failover email, blokir, maintenance, dan metrik; verifikasi hasilnya tercatat di `docs/release-checklist.md`
