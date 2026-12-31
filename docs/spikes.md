# Hasil spike

Dijalankan 28 Desember 2026 di workerd lokal (Windows 11, Intel i7-1165G7, Wrangler 4.177.0). Belum ada yang di-deploy ke Cloudflare.

| Task | Status |
|---|---|
| 1.2 Hash password | Lokal selesai; CPU di Cloudflare belum diukur |
| 1.3 Better Auth | Selesai |
| 1.4 SMTP | TLS dan pemetaan error selesai; pengiriman email nyata belum |
| 1.5 Tombol deploy | Migrasi lokal selesai; deploy belum |

## 1.2 Hash password

`node spikes/run-hash-local.mjs`, 30 request per path, waktu bolak-balik HTTP:

| Path | Median | p95 |
|---|---|---|
| Tanpa hash | 29,9 ms | 44,1 ms |
| Hash default Better Auth | 200,0 ms (n=10) | 243,6 ms |

- Hash menambah sekitar 170 ms di mesin ini. Ini latency, bukan CPU yang ditagih Cloudflare.
- Better Auth 1.7.32 sudah memakai scrypt `node:crypto` di bundle Wrangler, dibuktikan dari isi bundle. Override hash tidak diperlukan.
- Assumption: batas 10 ms di Workers Free tidak akan cukup, berdasarkan selisih di atas. Kepastiannya memerlukan deploy `spikes/wrangler.hash.jsonc` dan pembacaan CPU time di dashboard.

## 1.3 Better Auth

`npm run test:spikes` membuktikan di D1 lokal, dengan kunci Google tiruan:

- Login username menghasilkan bearer token, dan logout langsung membatalkannya.
- Google ID token diterima untuk beberapa client ID tanpa client secret.
- Audience yang tidak dikenal dan provider yang nonaktif ditolak.

## 1.4 SMTP

| Pemeriksaan | `worker-mailer` 1.3.1 | Nodemailer | `cloudflare:sockets` |
|---|---|---|---|
| Kode error 535, 550, 452 terbaca | ya, dari teks pesan | ya, terstruktur | - |
| Menolak login tanpa TLS | **tidak** | ya, dengan `requireTLS` | ditentukan klien |
| TLS port 465 | tidak diuji | gagal lokal | berhasil |
| TLS port 587 | tidak diuji | berhasil dengan peringatan | berhasil |
| Sertifikat dengan nama host salah | tidak diuji | ditolak | ditolak |

- `worker-mailer` mengirim password tanpa enkripsi jika server tidak menawarkan STARTTLS, dan tidak punya opsi untuk mencegahnya.
- Nodemailer menghubungi alamat IP hasil resolusinya sendiri. Di laptop ini port 465 gagal, dan port 587 bergantung pada `expectedServerHostname` yang menurut dokumentasi Cloudflare tidak didukung.
- Uji TLS memakai `smtp.gmail.com` tanpa kredensial dan tanpa mengirim email.
- Timeout setelah `DATA` tidak dapat dibedakan dari email yang sudah terkirim, sesuai hasil `unknown` di design.

Keputusan: klien SMTP kecil di atas `cloudflare:sockets` yang mewajibkan TLS.

## 1.5 Deploy

- Migrasi lokal berjalan pada database kosong. Menjalankannya lagi tidak mengubah apa pun.
- Dari kode Wrangler 4.177.0: `d1 migrations apply --remote` gagal jika D1 belum ada, jadi script deploy harus memastikan database tersedia sebelum migrasi.
- Dari kode yang sama: queue yang hanya dipakai sebagai consumer tidak dibuat otomatis. Dead-letter queue perlu juga dideklarasikan sebagai producer.
- `@cloudflare/vite-plugin` 2.x tidak membaca `wrangler.jsonc`. Dokumentasi tombol deploy menyebut project format `cf` melewati prompt secret, sehingga project ini memakai Vite biasa dan Wrangler.
- Belum diketahui apakah tombol deploy membuat D1 sebelum script deploy berjalan.
