# Mengatur pengiriman email

Email dipakai untuk kode verifikasi pendaftaran dan reset password. Atur akunnya di panel, menu **Provider email**. Perubahan langsung berlaku tanpa deploy ulang.

## Menambah akun Resend

1. Di Resend, buka **Domains**, tambahkan domain Anda, lalu pasang record DNS yang ditampilkan. Tunggu sampai statusnya terverifikasi.
2. Buat API key dengan izin mengirim saja (*Sending access*).
3. Di panel, pilih **Tambah provider** dan isi:

   | Field | Isi |
   |---|---|
   | Jenis | Resend |
   | Nama akun | Nama bebas, tampil di riwayat |
   | Nama pengirim | Nama yang dilihat penerima, boleh kosong |
   | Alamat pengirim | Alamat di domain yang sudah diverifikasi |
   | API key | API key dari langkah 2 |
   | Batas harian, Batas bulanan | Opsional |

4. Pilih **Kirim tes** pada akun itu.

## Menambah akun SMTP

| Field | Isi |
|---|---|
| Jenis | SMTP |
| Host | Nama server, misalnya `smtp.domain-anda.com` |
| Port | `465` (TLS) atau `587` (STARTTLS) |
| Username, Password | Akun SMTP. Beberapa layanan meminta *app password*, bukan password biasa |
| Alamat pengirim | Alamat yang boleh dipakai akun tersebut |

- Port 25 tidak didukung karena diblokir Cloudflare.
- Server harus memakai TLS dengan sertifikat resmi yang cocok dengan host. Tanpa itu, password tidak dikirim.
- Server SMTP yang alamatnya dilindungi proxy Cloudflare tidak dapat dihubungi. Pakai record DNS tanpa proxy.
- Jika host diganti, password harus diisi ulang.

## SPF, DKIM, dan DMARC

Pasang ketiganya di DNS domain pengirim agar email tidak masuk spam.

- **SPF:** satu record TXT yang menyebut semua layanan pengirim. Jangan membuat dua record SPF; gabungkan, misalnya `v=spf1 include:layanan-a include:layanan-b ~all`.
- **DKIM:** satu kunci per layanan. Resend memberikannya di halaman domain. Untuk SMTP, minta ke penyedia servernya.
- **DMARC:** mulai dengan TXT di `_dmarc.domain-anda` berisi `v=DMARC1; p=none; rua=mailto:alamat-laporan`, lalu perketat setelah laporannya bersih.

Semua provider sebaiknya memakai domain pengirim yang sama, sehingga perpindahan tidak terlihat oleh penerima.

## Urutan dan perpindahan otomatis

Email memakai akun teratas yang siap dipakai. Atur urutannya dengan tombol panah.

| Kejadian | Yang dilakukan sistem |
|---|---|
| Kuota atau batas Anda tercapai | Akun dilewati sampai hari atau bulan berikutnya (UTC, pukul 07.00 WIB) |
| Username, password, API key, atau pengirim ditolak | Akun ditandai **Perlu diperbaiki** dan dilewati sampai Anda menyimpannya lagi |
| Server bermasalah | Akun dijeda 1, 2, 4, 8, lalu 15 menit |
| Diminta menunggu | Dicoba lagi lewat akun yang sama |
| Alamat penerima ditolak | Email ditandai gagal, tanpa mencoba akun lain |
| Hasil tidak pasti | Dicoba paling banyak satu kali lagi, supaya penerima tidak mendapat email berulang |

Jika tidak ada akun yang siap, email dicoba lagi dengan jeda sampai kodenya kedaluwarsa (10 menit), lalu ditandai gagal.

**Kirim tes** memakai akun itu saja, juga saat akun sedang dijeda. Tes yang berhasil mengakhiri jedanya, misalnya setelah Anda menaikkan paket Resend.

## Aturan beberapa akun Resend

Resend melarang memakai beberapa akun untuk melewati kuota. Karena itu, saat satu akun Resend mencapai kuotanya, atau batas yang Anda isi di panel, **semua** akun Resend dilewati sampai periodenya berganti. Siapkan minimal satu akun SMTP sebagai cadangan. Untuk gangguan selain kuota, akun Resend lain tetap boleh dipakai.

## Kerahasiaan

Password dan API key disimpan terenkripsi dan tidak bisa dilihat lagi. Riwayat kirim memuat alamat penerima dan hasilnya, tanpa isi email atau kode, dan dihapus otomatis setelah 90 hari. Jika `APP_SECRET` diganti, semua kredensial harus diisi ulang.

## Mencoba secara lokal

`npm run dev` juga mencetak kode ke terminal, jadi pendaftaran bisa diuji tanpa provider email. Isi provider lewat panel lokal jika ingin mengirim email sungguhan.
