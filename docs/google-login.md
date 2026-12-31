# Mengaktifkan login Google

Anda memerlukan akun Google Cloud. Client secret tidak dipakai, jadi jangan memasukkannya ke panel atau aplikasi.

## 1. Siapkan project

1. Buka [Google Auth Platform](https://console.cloud.google.com/auth/overview) dan pilih atau buat project.
2. Isi **Branding**: nama aplikasi, email dukungan, beranda, dan kebijakan privasi.
3. Di **Audience**, pilih **External** agar semua akun Google bisa masuk, lalu pilih **Publish app** sebelum aplikasi dirilis.

## 2. Buat client ID

Di menu **Clients**, pilih **Create client**. Buat semuanya di project yang sama.

| Jenis | Diperlukan untuk | Yang diisi di Google | Field di panel |
|---|---|---|---|
| Web application | Android, dan server untuk iOS | Nama saja | Client ID Web |
| Android | Android | Package name dan SHA-1 | Client ID Android |
| iOS | iOS | Bundle ID | Client ID iOS |

Untuk Android, daftarkan SHA-1 dari kunci debug dan kunci rilis sebagai client terpisah. Jika memakai Play App Signing, ambil SHA-1 rilisnya dari Play Console.

## 3. Isi panel

Buka **Login Google**, isi client ID, centang **Aktifkan login Google**, lalu **Simpan pengaturan**. Aplikasi mengikutinya paling lambat 60 detik kemudian.

Backend menerima token yang ditujukan untuk salah satu client ID di panel. Menonaktifkan Google hanya mencegah login baru.

## 4. Pasang di aplikasi

- **Android (Credential Manager):** berikan **Client ID Web** ke `setServerClientId`, bukan client ID Android.
- **iOS (Google Sign-In):** isi `GIDClientID` dengan Client ID iOS, `GIDServerClientID` dengan Client ID Web, dan tambahkan URL scheme dari halaman client iOS.

Kirim ID token yang diterima ke backend:

```bash
curl -s "$API/api/auth/sign-in/google" -H 'content-type: application/json' \
  -d "{\"idToken\":\"$ID_TOKEN\"}"
```

Jawabannya sama dengan login email. Jika aplikasi memakai nonce saat meminta token, kirim nilainya di field `nonce`. Pakai nilai acak baru untuk setiap login.

## 5. Uji tanpa aplikasi mobile

1. Pada client Web, tambahkan `http://localhost` dan `http://localhost:8000` di **Authorized JavaScript origins**. Perubahan bisa perlu beberapa menit.
2. Simpan sebagai `index.html` di folder kosong, lalu ganti `CLIENT_ID_WEB`:

   ```html
   <!doctype html>
   <meta charset="utf-8" />
   <meta name="referrer" content="no-referrer-when-downgrade" />
   <script src="https://accounts.google.com/gsi/client" async></script>
   <div id="g_id_onload" data-client_id="CLIENT_ID_WEB" data-callback="show" data-auto_prompt="false"></div>
   <div class="g_id_signin"></div>
   <textarea id="token" rows="12" cols="80" aria-label="ID token"></textarea>
   <script>function show(result) { document.getElementById("token").value = result.credential; }</script>
   ```

3. Jalankan `npx serve -l 8000` di folder itu, buka `http://localhost:8000`, dan login.
4. Salin token ke `ID_TOKEN` dan jalankan perintah `curl` di atas. Token berlaku satu jam. Perlakukan seperti password.

## Akun yang sudah ada

| Keadaan | Hasil |
|---|---|
| Email belum terdaftar | Akun baru dibuat |
| Email terdaftar dan sudah diverifikasi | Google ditambahkan ke akun yang sama |
| Email terdaftar tetapi belum diverifikasi | Ditolak dengan `ACCOUNT_NOT_LINKED` |

Pada kasus terakhir, arahkan pengguna untuk **mendaftar lagi** dengan email dan password baru, lalu memasukkan kode. Pendaftaran ulang mengganti password lama, yang mungkin dibuat orang lain.

## Masalah umum

| Kode | Penyebab |
|---|---|
| `GOOGLE_DISABLED` | Login Google belum diaktifkan di panel |
| `INVALID_GOOGLE_TOKEN` | Client ID tidak cocok dengan panel, token lebih dari satu jam, atau nonce berbeda |
| `GOOGLE_EMAIL_NOT_VERIFIED` | Email akun Google itu belum diverifikasi |
