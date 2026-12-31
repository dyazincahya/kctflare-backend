# Design

## Context

Project masih kosong. Motivasi dan scope ada di proposal.md, perilaku ada di specs/. Batasan yang membentuk desain, berdasarkan dokumentasi Cloudflare per Desember 2026:

- CPU per request 10 ms di Free dan default 30 detik di Paid; memori 128 MB per isolate.
- D1 tidak mendukung transaksi interaktif. Operasi atomik memakai `batch()`.
- Memori isolate tidak dibagi, sehingga tidak dapat dipakai untuk state yang harus konsisten.
- Koneksi TCP keluar ke port 25 diblokir. Sertifikat TLS harus dari CA publik.
- Analytics Engine menyimpan data tiga bulan dan dibaca lewat HTTP SQL API.

## Goals / Non-Goals

**Goals:**

- Satu Worker dan satu perintah deploy untuk API, panel, dan consumer antrean.
- Semua integrasi eksternal opsional saat instalasi dan dikonfigurasi dari panel.
- Batas modul yang jelas agar fitur KCT berikutnya dapat ditambahkan.

**Non-Goals:**

- Login Google di panel admin dan alur OAuth berbasis redirect.
- Memilih region D1 secara otomatis pada deploy satu klik.
- Sinkronisasi kuota yang tepat dengan pemakaian provider di luar aplikasi ini.

## Decisions

### 1. Satu Worker: Hono, D1, dan SPA Vue 3

```text
Mobile --Bearer--> /api/v1, /api/auth --+
                                        +--> Hono --> service --> Drizzle --> D1
Admin --cookie---> /api/admin ----------+              |
Browser ---------> /admin (assets)                     +--> Queue --> consumer
                                                                       |
                                               Resend API / SMTP <-----+
```

Hono dipilih karena berbasis Web Standards dan ringan. NestJS dan Express membawa lebih banyak ketergantungan Node. SPA dibangun dengan Vue 3 dan Vite, lalu disajikan dari static assets yang tidak dikenai biaya request. `run_worker_first` mencakup `/api/*` agar path API yang salah tidak jatuh ke fallback SPA.

```text
src/
  index.ts          fetch, queue, scheduled
  platform/         env, error, request id, rate limit, crypto, metrics
  db/               schema Drizzle
  modules/<nama>/   routes, service, schema validasi
admin/              SPA
migrations/         SQL
```

Zod dipakai sebagai satu sumber untuk validasi dan OpenAPI.

### 2. Better Auth, dengan endpoint admin dibungkus

Better Auth memakai adapter Drizzle `sqlite` dengan opsi transaksi nonaktif. Plugin: `admin`, `bearer`, dan `emailOTP`. Login username tidak memakai plugin: `/api/admin/session` mencari admin dengan username atau email itu, lalu memakai login email biasa. Email diterima karena pengguna yang dijadikan admin belum punya username. Instance dibuat per request karena binding dan konfigurasi Google bersifat runtime.

Plugin admin mengekspos `/api/auth/admin/*`, yang akan melewati aturan ganti password, audit, dan perlindungan admin terakhir. `/api/auth` karena itu memakai daftar endpoint yang diizinkan: pendaftaran, login, logout, verifikasi, dan reset password. Semua path lain, termasuk admin, login tanpa password, dan `list-sessions` yang mengembalikan token, menjawab 404. Panel hanya memakai `/api/admin/*`. Perubahan pengguna di sana ditulis langsung ke D1, bukan lewat fungsi plugin admin, supaya perubahan dan catatan auditnya berada dalam satu batch.

Syarat admin aktif terakhir menjadi bagian dari pernyataan SQL yang menurunkan, memblokir, atau menghapus, sehingga request bersamaan tidak dapat meloloskan keduanya. Admin aktif berarti emailnya terverifikasi dan tidak sedang diblokir.

Cookie cache sesi dimatikan agar pencabutan langsung berlaku, dengan biaya satu pembacaan D1 per request. JWT tidak dipakai karena tidak dapat langsung dicabut.

`/api/auth` dan `/api/v1` hanya menerima Bearer token bertanda tangan, bukan cookie, sehingga tidak terbuka untuk CSRF dan token mentah di database tidak dapat dipakai.

Selama email belum diverifikasi, pendaftaran terbaru menggantikan nama dan password sebelumnya. Ini mencegah orang yang lebih dulu mendaftarkan email milik orang lain menguasai akunnya. Kode yang salah, kedaluwarsa, atau melewati batas dijawab dengan error yang sama agar tidak mengungkap keberadaan akun.

Verifikasi dan reset memakai OTP, bukan tautan, sehingga aplikasi mobile tidak memerlukan deep link.

Alternatif auth buatan sendiri ditolak karena menambah permukaan risiko keamanan.

### 3. Hash password memakai scrypt dari `node:crypto`

Laporan pengguna menyebut scrypt berbasis JavaScript di Better Auth memakan beberapa detik CPU di Workers. Better Auth 1.7.32 sudah memilih scrypt native di bundle Wrangler, sehingga hash default dipakai tanpa override. Test build menjaga agar bundle tidak kembali ke versi JavaScript. Parameter tidak diturunkan demi memenuhi batas Free. Spike 1.2 mengukur biayanya di Cloudflare; jika melebihi 10 ms, README menyatakan Workers Paid sebagai syarat.

### 4. Admin default dari migrasi, dengan penggantian password wajib

Migrasi seed memasukkan admin `admin`, hash dari `admin123`, email placeholder berdomain `.invalid`, dan `must_change_password = 1`. Migrasi hanya berjalan sekali, sehingga deploy ulang tidak mengembalikan akun atau password default. Alternatif membuat admin saat request pertama ditolak karena rawan race.

Middleware `/api/admin` memeriksa urutan: sesi, role, lalu `must_change_password`. Karena password default diketahui umum, siapa pun yang menemukan URL sebelum login pertama dapat mengambil alih instalasi. Data pengguna belum ada pada saat itu, dan README meminta pemilik login segera setelah deploy. Pemulihan akses memakai skrip lokal yang menghasilkan SQL untuk dijalankan lewat Wrangler.

### 5. Konfigurasi runtime terenkripsi

Tabel `setting` menyimpan konfigurasi Google, app config, dan metrik. Tabel `email_provider` menyimpan akun email. Nilai rahasia dienkripsi AES-256-GCM dengan IV acak dan identitas baris sebagai additional data.

Hanya `APP_SECRET` yang diminta saat instalasi. Kunci Better Auth dan kunci enkripsi diturunkan darinya lewat HKDF dengan konteks berbeda. Ciphertext menyimpan versi kunci. Mengganti `APP_SECRET` membatalkan sesi dan mengharuskan kredensial diisi ulang; ini didokumentasikan.

Konfigurasi non-rahasia boleh di-cache per isolate paling lama 30 detik, di bawah batas 60 detik pada spec.

### 6. Google lewat ID token

Aplikasi memperoleh ID token dari SDK Google, lalu backend memeriksanya terhadap daftar client ID Web, Android, dan iOS. Alur ini tidak memerlukan client secret, sehingga panel tidak memintanya. Spike 1.3 membuktikan Better Auth menerima konfigurasi tersebut.

Aplikasi memanggil `/api/auth/sign-in/google`, yang hanya menerima ID token; `/sign-in/social` milik library tetap tertutup. Token yang emailnya belum diverifikasi Google ditolak sebelum ada data tersimpan, karena akun seperti itu akan tetap terhubung saat pemilik email yang sebenarnya mendaftar. ID token tidak disimpan di database.

### 7. Email: antrean, adapter, dan failover antar-provider

Layanan email menulis baris `email_message`, lalu mengirim ID dan payload ke Queue. OTP dienkripsi di payload dan tidak disimpan di riwayat. Kontrak adapter:

```text
send(message) --> sent | quota_exhausted(daily|monthly) | rate_limited(retryAfter)
                | auth_failed | recipient_rejected | unavailable | unknown
```

| Hasil | Status akun | Tindakan pada email |
|---|---|---|
| `quota_exhausted` | jeda sampai periode berikutnya (UTC) | akun berikutnya |
| `rate_limited` | tetap aktif | tunggu, akun yang sama |
| `auth_failed` | perlu diperbaiki | akun berikutnya |
| `unavailable` | jeda bertingkat | akun berikutnya |
| `recipient_rejected` | tetap aktif | gagal permanen |
| `unknown` | tetap aktif | maksimal satu percobaan ulang |

Kuota lokal dicadangkan secara atomik di `email_usage` per akun dan periode sebelum pengiriman, lalu dikembalikan jika pasti gagal. Consumer mengklaim `email_message` dengan update bersyarat dan lease, sehingga tugas yang terulang tidak mengirim dua kali. Percobaan dicatat sebagai `unknown` sebelum pengiriman dan diperbarui dengan hasilnya, sehingga Worker yang mati di tengah pengiriman tetap terhitung dalam batas satu percobaan ulang. Resend juga diberi idempotency key dari ID email.

Acceptable Use Policy Resend melarang memakai beberapa akun untuk menghindari kuota atau limit. Karena itu, jika satu akun Resend kehabisan kuota, semua akun Resend dikeluarkan dari pemilihan. Batas yang diisi admin pada akun Resend diperlakukan sama karena biasanya mencerminkan kuota itu. Panel menjelaskan aturan ini.

SMTP memakai klien kecil di atas `cloudflare:sockets` yang selalu mewajibkan TLS sebelum login: TLS langsung di port 465, STARTTLS di port 587. `worker-mailer` ditolak karena mengirim password tanpa enkripsi jika server tidak menawarkan STARTTLS. Nodemailer ditolak karena menghubungi alamat IP secara langsung, yang bermasalah dengan pemeriksaan TLS di Workers. Klien menolak karakter CR dan LF pada alamat dan header. Rinciannya ada di `docs/spikes.md`. Password wajib diisi ulang jika host diganti, agar password tersimpan tidak dapat dialihkan ke server lain.

Email percobaan dikirim langsung tanpa antrean dan failover. Jika berhasil, jeda akun berakhir. Setelah batas retry, pesan masuk dead-letter queue yang consumer-nya menandai email gagal.

### 8. Rate limit dua lapis

Endpoint auth memakai penghitung atomik sendiri di D1 agar konsisten, dengan kunci per alamat (`cf-connecting-ip`, per /64 untuk IPv6) dan per akun. Limiter bawaan Better Auth dimatikan karena hanya mengenal alamat, dan jendelanya mundur setiap kali ada request. API umum memakai Rate Limiting binding, yang bersifat perkiraan dan per lokasi tetapi tidak menulis ke D1.

### 9. Metrik di Analytics Engine, audit di D1

Metrik per request tidak ditulis ke D1 karena volume tulisnya. Middleware menulis pola route, metode, status, dan durasi ke Analytics Engine. Dashboard membacanya lewat SQL API memakai account ID dan token `Account Analytics: Read` dari panel. Query menghitung `_sample_interval` dan hanya menerima rentang waktu dari daftar tetap. Hasil di-cache 60 detik.

Request dihitung gagal mulai status 400, dan hari dimulai tengah malam WIB. Token dicoba ke Cloudflare sebelum disimpan. Dataset baru ada setelah data pertama ditulis, jadi dataset yang belum ada ditampilkan sebagai grafik kosong. Ringkasan pengguna dan email hanya membaca D1, sehingga tidak bergantung pada kredensial metrik.

Audit ditulis dalam `batch()` yang sama jika perubahan dilakukan langsung lewat D1. Untuk operasi lewat Better Auth, entri `pending` ditulis dahulu lalu diperbarui dengan hasilnya, sehingga tidak ada aksi yang hilang tanpa jejak. Cron harian menghapus audit yang melewati retensi dan data auth kedaluwarsa.

### 10. Deploy satu klik

Konfigurasi Wrangler mendeklarasikan D1, Queue, dead-letter queue, Analytics Engine, Rate Limiting, assets, dan cron. Script `deploy` menjalankan build, migrasi remote, lalu `wrangler deploy`. `APP_SECRET` dideklarasikan di `.dev.vars.example` dengan nilai contoh yang ditolak aplikasi, dan deskripsinya di `package.json` meminta pemilik membuat nilai acak.

Migrasi remote gagal jika database belum ada, sehingga script deploy membuat D1 yang hilang secara idempoten sebelum migrasi. Dead-letter queue juga dideklarasikan sebagai producer agar dibuat otomatis. Spike 1.5 memastikan perilaku ini lewat tombol deploy. Database dibuat dengan petunjuk lokasi `apac`, yang dapat diganti lewat `D1_LOCATION`. Saat `wrangler deploy` berjalan, database itu dikenali dari namanya. Karena `APP_SECRET` wajib ada, deploy pertama lewat terminal menyertakannya dengan `--secrets-file`.

Build memakai Vite biasa dan Wrangler, bukan `@cloudflare/vite-plugin`, karena versi 2 hanya menerima konfigurasi `cf`, dan format itu melewati prompt secret pada tombol deploy.

### 11. Keamanan panel

Cookie sesi `__Host-kct_admin` memakai `HttpOnly`, `Secure`, dan `SameSite=Strict`, dan berlaku paling lama 7 hari. `/api/admin` hanya menerima cookie ini, bukan Bearer token. Request perubahan harus berasal dari situs yang sama menurut `Sec-Fetch-Site` atau `Origin`. Login panel dibatasi 10 percobaan per 10 menit per alamat; batas per username dibuat longgar agar orang lain tidak mudah mengunci pemilik. Panel disajikan dengan Content Security Policy tanpa script inline. Cloudflare Access dapat ditambahkan pemilik sebagai lapisan opsional jika memakai custom domain.

### 12. Tampilan panel: gaya GitHub Primer dengan warna KCT

Panel mengikuti pola visual GitHub: header, navigasi samping, tabel berbingkai, label status, tombol, kepadatan informasi, serta skala spasi dan tipografinya. Token dasar berasal dari `@primer/primitives` (lisensi MIT). Komponen dibuat sendiri sebagai komponen Vue karena library komponen resmi Primer ditujukan untuk React. Logo, nama, dan ilustrasi GitHub tidak dipakai.

Header keamanan panel, termasuk CSP tanpa `unsafe-inline`, ada di `public/_headers` dan dipasang oleh static assets Workers. Jika sesi berakhir atau dicabut, panel kembali ke halaman login lalu ke halaman semula.

Warna aksen diganti dengan palet logo KCT:

| Warna | Kontras di putih | Pemakaian |
|---|---|---|
| Biru tua `#25508F` | 8,0:1 | tautan, tombol utama, dan fokus |
| Biru muda `#3BBCFA` | 2,2:1 | logo dan garis aksen; bukan teks |
| Abu `#97959A` | 3,0:1 | dekorasi; bukan teks |

Tombol utama memakai biru KCT, bukan hijau GitHub. Hijau, kuning, dan merah Primer tetap dipakai hanya untuk status. Panel hanya memakai tema terang, sesuai permintaan pemilik pada 31 Desember 2026. Logo di panel dan favicon memakai simbol KCT tanpa teks, dalam SVG persegi berlatar transparan. Semua halaman, termasuk login, memakai latar abu muda dengan permukaan putih, judul 24 px, dan formulir selebar maksimal 640 px.

## Risks / Trade-offs

- [Password default diketahui umum] → Semua fungsi admin terkunci sampai password diganti, dan README meminta login segera setelah deploy.
- [CPU hashing melewati batas Free] → Ukur sejak awal; nyatakan Workers Paid sebagai syarat jika terbukti.
- [Better Auth berubah antarversi] → Kunci versi dan jalankan test integrasi saat upgrade.
- [Klien SMTP sendiri menambah kode yang harus dirawat] → Batasi ke AUTH PLAIN/LOGIN dan email teks/HTML, uji dengan server tiruan dan nyata.
- [Timeout SMTP setelah data terkirim menyebabkan email ganda] → Batasi menjadi satu percobaan ulang; OTP yang sama tetap dapat dipakai.
- [Semua provider habis kuota] → Pendaftaran email dan reset tertunda; dashboard memberi peringatan.
- [App Store mungkin mewajibkan opsi seperti Sign in with Apple jika ada login Google] → Belum diverifikasi; periksa pedoman sebelum rilis iOS.
- [D1 deploy satu klik dibuat di lokasi yang dipilih otomatis] → README menyediakan cara manual dengan hint `apac`. Lokasi perlu dipilih sebelum ada data.
- [Repositori tombol deploy bersifat publik] → Tidak ada secret di repositori; CI menjalankan secret scanning.

## Migration Plan

1. Jalankan spike pada akun Cloudflare percobaan.
2. Deploy lewat tombol, periksa health check, lalu ganti password admin.
3. Konfigurasikan email, kirim email percobaan, lalu aktifkan Google bila diperlukan.
4. Rollback aplikasi memakai versi Worker sebelumnya. Migrasi harus kompatibel dengan satu versi sebelumnya; pemulihan data memakai D1 Time Travel.

## Open Questions

- URL repositori publik untuk tombol deploy. Dibutuhkan sebelum task 10.4 dan tidak memengaruhi task lain.
