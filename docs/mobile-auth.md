# Autentikasi untuk aplikasi mobile

Semua request dan respons memakai JSON lewat HTTPS. Contoh di bawah memakai tiga variabel:

- `API`: alamat backend, misalnya `http://localhost:8787`
- `EMAIL`: email pengguna
- `OTP` dan `TOKEN`: kode dari email dan token hasil login

Kode dikirim lewat email (lihat [email.md](email.md)). Saat pengembangan lokal, `npm run dev` juga menampilkannya di terminal. Ini hanya berlaku untuk alamat lokal, termasuk `10.0.2.2` dari emulator Android dan `192.168.x.x`.

## Daftar

```bash
curl -s "$API/api/auth/sign-up/email" -H 'content-type: application/json' \
  -d "{\"name\":\"Budi\",\"email\":\"$EMAIL\",\"password\":\"rahasia-pertama\"}"
```

Password 8 sampai 128 karakter. Jawabannya selalu `{"success":true}`, juga jika email sudah terdaftar. Tampilkan pesan netral seperti "Periksa email Anda", jangan "Akun berhasil dibuat".

## Verifikasi email

```bash
curl -s "$API/api/auth/email-otp/verify-email" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"otp\":\"$OTP\"}"
```

Kode berlaku 10 menit dan batal setelah tiga kali salah. Meminta kode baru membatalkan kode lama:

```bash
curl -s "$API/api/auth/email-otp/send-verification-otp" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\"}"
```

Verifikasi tidak langsung membuat sesi. Lanjutkan dengan login.

## Login

```bash
curl -s "$API/api/auth/sign-in/email" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"rahasia-pertama\"}"
```

```json
{ "token": "...", "user": { "id": "...", "name": "Budi", "email": "budi@example.com" } }
```

Kirim token apa adanya pada setiap request:

```bash
curl -s "$API/api/v1/me" -H "authorization: Bearer $TOKEN"
```

Sesi berlaku 30 hari dan diperpanjang otomatis selama dipakai. Tidak ada refresh token.

## Login Google

Tampilkan tombol Google hanya jika `google.enabled` bernilai `true`:

```bash
curl -s "$API/api/v1/auth-methods"
```

Kirim ID token dari SDK Google. Jawabannya sama dengan login email.

```bash
curl -s "$API/api/auth/sign-in/google" -H 'content-type: application/json' \
  -d "{\"idToken\":\"$ID_TOKEN\"}"
```

Pengaturan client ID ada di [google-login.md](google-login.md).

## Versi aplikasi dan maintenance

Panggil setiap kali aplikasi dibuka, dengan `platform` `android` atau `ios`:

```bash
curl -s "$API/api/v1/app-config?platform=android"
```

- Versi terpasang di bawah `minimumVersion`: minta pengguna memperbarui lewat `storeUrl` sebelum melanjutkan.
- Versi di bawah `latestVersion`: tawarkan pembaruan.
- Bandingkan versi per angka, bukan sebagai teks: 1.10.0 lebih baru daripada 1.9.0.
- `maintenance.enabled`: tampilkan `maintenance.message`. Selama itu, `/api/v1` menjawab 503 `MAINTENANCE`. Jangan menghapus token.

## Reset password

```bash
curl -s "$API/api/auth/email-otp/request-password-reset" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\"}"
```

```bash
curl -s "$API/api/auth/email-otp/reset-password" -H 'content-type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"otp\":\"$OTP\",\"password\":\"rahasia-pertama\"}"
```

Reset yang berhasil mencabut semua sesi di semua perangkat, jadi pengguna harus login lagi.

## Profil, sesi, dan hapus akun

```bash
curl -s -X PATCH "$API/api/v1/me" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"name":"Budi Santoso"}'
```

```bash
curl -s "$API/api/v1/me/sessions" -H "authorization: Bearer $TOKEN"
```

| Request | Fungsi |
|---|---|
| `DELETE /api/v1/me/sessions/{id}` | Cabut satu sesi |
| `DELETE /api/v1/me/sessions` | Cabut semua sesi selain sesi ini |
| `POST /api/v1/me/deletion` | Hapus akun permanen, dengan `{"password":"..."}` |

Jika `hasPassword` pada profil bernilai `false`, akun tidak punya password. Minta pengguna login ulang, lalu kirim `{}` ke `/me/deletion` dalam 10 menit.

Skema lengkap `/api/v1` ada di `/api/v1/openapi.json`.

## Logout

```bash
curl -s -X POST "$API/api/auth/sign-out" -H "authorization: Bearer $TOKEN"
```

Hapus token dari perangkat walaupun request ini gagal, misalnya karena tidak ada jaringan.

## Menyimpan token

- Android: enkripsi token dengan kunci di Android Keystore, dan kecualikan berkasnya dari backup otomatis.
- iOS: Keychain dengan `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`.
- Flutter atau React Native: pakai pustaka yang menyimpan ke Keystore dan Keychain, misalnya `flutter_secure_storage`.

Jangan menyimpan token di SharedPreferences biasa, UserDefaults, AsyncStorage, log, atau laporan crash. Jangan menyimpan password.

## Menangani error

```json
{ "error": { "code": "INVALID_CREDENTIALS", "message": "Email atau password salah.", "requestId": "..." } }
```

Gunakan `code` untuk logika. `message` boleh ditampilkan ke pengguna. Sertakan `requestId` saat melaporkan masalah.

| Status | Kode | Tindakan |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Tampilkan pesan per field dari `fields` |
| 400 | `INVALID_OTP` | Tawarkan kirim ulang kode |
| 401 | `INVALID_CREDENTIALS` | Email atau password salah |
| 401 | `UNAUTHORIZED` | Hapus token, arahkan ke login |
| 403 | `EMAIL_NOT_VERIFIED` | Arahkan ke layar verifikasi |
| 401 | `INVALID_GOOGLE_TOKEN` | Ulangi login Google |
| 403 | `GOOGLE_DISABLED`, `GOOGLE_EMAIL_NOT_VERIFIED` | Tawarkan login dengan email |
| 409 | `ACCOUNT_NOT_LINKED` | Arahkan ke pendaftaran dengan email |
| 403 | `ACCOUNT_BLOCKED` | Tampilkan pesan |
| 403 | `INVALID_PASSWORD`, `REAUTHENTICATION_REQUIRED` | Konfirmasi hapus akun gagal |
| 409 | `LAST_ADMIN` | Akun admin terakhir tidak dapat dihapus |
| 429 | `RATE_LIMITED` | Tunggu sesuai header `Retry-After` (detik) |
| 503 | `MAINTENANCE` | Tampilkan `message` |
| 503 | `SERVICE_UNAVAILABLE` | Coba lagi nanti |

## Batas percobaan

| Endpoint | Per akun | Per alamat IP |
|---|---|---|
| Login, verifikasi, kirim password baru | 10 per 10 menit | 50 per 10 menit |
| Login Google | tidak ada | 50 per 10 menit |
| Daftar, minta kode, minta reset | 5 per jam | 30 per jam |

Batas dihitung terpisah untuk setiap endpoint.
