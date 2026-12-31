# Memulihkan akses admin

Pakai langkah ini jika password admin hilang, admin terakhir terblokir, atau akun admin terhapus. Anda memerlukan salinan project ini dan akses ke akun Cloudflare tempat API berjalan.

1. Buat berkas SQL dan password sementara:

   ```bash
   npm run admin:recover -- --username admin
   ```

   Jika username itu belum ada, skrip menyiapkan admin baru dengan nama tersebut.

2. Jalankan pada database produksi:

   ```bash
   npx wrangler d1 execute DB --remote --file admin-recovery.sql
   ```

   Pakai `--local` sebagai pengganti `--remote` untuk database lokal.

3. Login ke panel dengan password sementara. Panel langsung meminta password baru.

4. Hapus `admin-recovery.sql`.

Pemulihan ini membuka blokir akun tersebut, menjadikannya admin, mencabut semua sesinya, dan menghapus batas percobaan login panel. Data pengguna lain tidak berubah. Tindakan ini tercatat di audit log sebagai "Memulihkan akses admin".
