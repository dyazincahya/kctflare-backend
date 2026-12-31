# Proposal

## Why

Aplikasi mobile KCT membutuhkan base API untuk pengguna publik, dan belum ada backend maupun database. Fondasi yang dapat dipasang sendiri ke Cloudflare, lengkap dengan panel admin, membuat modul berikutnya tidak perlu membangun ulang auth, email, dan monitoring.

## What Changes

- API berversi untuk mobile dengan format error, validasi, rate limit, health check, dan dokumentasi OpenAPI yang seragam.
- Pendaftaran dan login publik lewat email + password serta Google, termasuk verifikasi email, reset password, manajemen sesi, dan penghapusan akun.
- Login Google dikonfigurasi dan diaktifkan dari panel admin tanpa deploy ulang.
- Pengiriman email multi-provider (SMTP dan Resend, multi-akun) dengan failover otomatis, dikelola dari panel admin.
- Panel admin sederhana: dashboard, user, sesi, email, Google, app config, monitoring, dan audit log.
- Admin default saat instalasi: username `admin`, password `admin123`, wajib diganti pada login pertama.
- Instalasi lewat tombol Deploy to Cloudflare.

## Capabilities

### New Capabilities

- `api-platform`: kontrak umum API: versi, error, validasi, request ID, rate limit, health check, dan dokumentasi.
- `user-auth`: pendaftaran, login, verifikasi email, reset password, sesi, dan penghapusan akun oleh pengguna.
- `auth-provider-settings`: konfigurasi login Google oleh admin.
- `admin-access`: admin default, penggantian password wajib, dan pembatasan akses panel.
- `user-management`: pengelolaan user, role, blokir, dan sesi oleh admin.
- `email-delivery`: akun provider email, kuota, failover, dan riwayat pengiriman.
- `app-config`: versi minimum aplikasi dan maintenance mode.
- `audit-log`: catatan aksi admin.
- `api-monitoring`: metrik penggunaan, error, dan latency API.
- `deployment`: instalasi satu klik dan migrasi database.

### Modified Capabilities

Tidak ada.

## Impact

- **Kode**: project baru, belum ada kode yang terpengaruh.
- **Layanan Cloudflare**: Workers, static assets, D1, Queues, Analytics Engine, Rate Limiting.
- **Biaya**: Workers Paid (mulai $5/bulan) diasumsikan untuk login password. Spike pada tasks.md akan memastikannya.
- **Layanan eksternal**: Resend dan/atau server SMTP, Google Cloud OAuth client.
- **Repositori**: tombol deploy mensyaratkan repositori publik di GitHub atau GitLab.
- **Di luar scope**: Sign in with Apple, upload file, push notification, role granular, dan multi-tenant.
