# Verifikasi rilis

Diisi saat memeriksa instalasi di Cloudflare. **Belum pernah dijalankan.** Semua hasil sejauh ini berasal dari Worker lokal.

| Tanggal | Alamat | Versi | Cara instalasi |
|---|---|---|---|
| | | | |

## Deploy

| Pemeriksaan | Hasil |
|---|---|
| Deploy pertama selesai; D1, kedua queue, dan cron terbentuk | |
| Tombol deploy meminta `APP_SECRET`, dan deploy pertamanya tidak ditolak karena secret belum ada | |
| `/api/v1/health` menjawab 200 | |
| Dengan `APP_SECRET` contoh, endpoint lain menjawab 503 dan log menyebut penyebabnya | |
| Deploy kedua tidak mengubah password dan pengaturan | |
| `npx wrangler rollback` mengembalikan versi sebelumnya | |
| Header CSP ada di `/admin`, dan konsol browser bersih | |

## Fungsi

| Pemeriksaan | Hasil |
|---|---|
| Login `admin` / `admin123` meminta password baru | |
| Email percobaan diterima lewat SMTP port 465, SMTP port 587, dan Resend | |
| Daftar, kode verifikasi diterima, lalu login | |
| Reset password lewat email | |
| Login Google dari klien percobaan | |
| Failover: provider pertama dibuat gagal, email terkirim lewat provider kedua | |
| Pengguna yang diblokir langsung keluar dan tidak bisa login | |
| Maintenance mode: `/api/v1` menjawab 503, panel tetap terbuka | |
| Akses metrik tersimpan, dan grafik cocok dengan request yang dikirim | |
| Cron harian berjalan tanpa error | |

## Ukuran

| Ukuran | Nilai |
|---|---|
| CPU login, median dan p95 (menentukan apakah Workers Paid wajib) | |
| Ukuran Worker dan waktu mulai | |
