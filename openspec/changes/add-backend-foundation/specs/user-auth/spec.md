# Spec Delta

## Purpose

Memungkinkan pengguna publik aplikasi mobile membuat akun, login dengan aman, dan mengendalikan sesi serta akunnya sendiri.

## ADDED Requirements

### Requirement: Pendaftaran dengan email
Pengguna SHALL dapat mendaftar dengan nama, email, dan password 8 sampai 128 karakter. Akun baru SHALL selalu mendapat role `user`.

#### Scenario: Pendaftaran berhasil
- **WHEN** pengguna mendaftar dengan data valid dan email yang belum terpakai
- **THEN** akun dibuat dalam status belum terverifikasi
- **AND** kode verifikasi dikirim ke email tersebut

#### Scenario: Mencoba menetapkan role
- **WHEN** request pendaftaran menyertakan role `admin`
- **THEN** akun yang dibuat tidak memperoleh role `admin`

#### Scenario: Email sudah terdaftar
- **WHEN** pengguna mendaftar dengan email yang sudah terpakai
- **THEN** respons tidak mengungkapkan bahwa email itu terdaftar

### Requirement: Verifikasi email
Login dengan email + password SHALL ditolak sampai email diverifikasi dengan kode sekali pakai yang berlaku terbatas dan dibatasi jumlah percobaannya.

#### Scenario: Kode benar
- **WHEN** pengguna memasukkan kode yang benar dan masih berlaku
- **THEN** email ditandai terverifikasi dan kode tidak dapat dipakai lagi

#### Scenario: Kode salah berulang
- **WHEN** percobaan kode melebihi batas
- **THEN** kode dibatalkan dan pengguna harus meminta kode baru

### Requirement: Login dengan email
Pengguna terverifikasi SHALL dapat login dengan email dan password lalu menerima token sesi untuk aplikasi mobile.

#### Scenario: Kredensial benar
- **WHEN** pengguna terverifikasi memasukkan kredensial yang benar
- **THEN** sistem mengembalikan token sesi yang diterima sebagai Bearer token

#### Scenario: Kredensial salah
- **WHEN** email tidak terdaftar atau password salah
- **THEN** sistem mengembalikan error yang sama untuk kedua kasus

### Requirement: Login dengan Google
Jika diaktifkan, sistem SHALL menerima Google ID token dari aplikasi dan memverifikasi tanda tangan, penerbit, masa berlaku, serta audience sebelum membuat sesi.

#### Scenario: Token valid
- **WHEN** aplikasi mengirim ID token valid untuk client ID yang terdaftar
- **THEN** sistem membuat akun jika belum ada dan mengembalikan token sesi

#### Scenario: Audience tidak dikenal
- **WHEN** ID token diterbitkan untuk client ID yang tidak terdaftar
- **THEN** sistem menolak login

#### Scenario: Google dinonaktifkan
- **WHEN** login Google dinonaktifkan oleh admin
- **THEN** sistem menolak percobaan login Google dan metode email tetap berfungsi

### Requirement: Penggabungan akun
Sistem SHALL menggabungkan login Google ke akun yang sudah ada hanya jika email sudah terverifikasi di kedua sisi.

#### Scenario: Kedua email terverifikasi
- **WHEN** pengguna login Google dengan email yang sama dengan akun lokal terverifikasi
- **THEN** kedua metode masuk ke akun yang sama

#### Scenario: Akun lokal belum terverifikasi
- **WHEN** akun lokal dengan email yang sama belum terverifikasi
- **THEN** sistem tidak menggabungkan akun secara otomatis

### Requirement: Reset password
Pengguna SHALL dapat mereset password dengan kode sekali pakai yang dikirim lewat email. Reset yang berhasil SHALL mencabut semua sesi pengguna.

#### Scenario: Reset berhasil
- **WHEN** pengguna mengirim kode yang valid dan password baru
- **THEN** password berubah dan semua sesi lama tidak berlaku

#### Scenario: Email tidak terdaftar
- **WHEN** reset diminta untuk email yang tidak terdaftar
- **THEN** responsnya sama dengan email terdaftar

### Requirement: Batas percobaan autentikasi
Sistem SHALL menerapkan batas percobaan yang konsisten lintas instance untuk login, pendaftaran, verifikasi, dan reset password.

#### Scenario: Brute force
- **WHEN** percobaan login melewati batas dalam jendela waktu yang ditentukan
- **THEN** sistem mengembalikan 429 sampai jendela waktu berakhir

### Requirement: Kendali sesi
Pengguna SHALL dapat melihat dan mencabut sesinya. Pencabutan SHALL berlaku pada request berikutnya.

#### Scenario: Logout
- **WHEN** pengguna logout
- **THEN** token sesi tersebut ditolak pada request berikutnya

### Requirement: Profil pengguna
Pengguna SHALL dapat melihat profilnya dan mengubah nama tampilannya sendiri.

#### Scenario: Mengubah nama
- **WHEN** pengguna yang login mengirim nama valid
- **THEN** profilnya diperbarui
- **AND** role serta status akunnya tidak berubah

### Requirement: Penghapusan akun
Pengguna SHALL dapat menghapus akunnya setelah konfirmasi identitas ulang. Penghapusan SHALL menghapus data pribadi dan semua sesi.

#### Scenario: Akun dihapus
- **WHEN** pengguna mengonfirmasi penghapusan
- **THEN** akun tidak dapat dipakai login dan semua sesinya ditolak

#### Scenario: Admin aktif terakhir
- **WHEN** admin aktif terakhir mencoba menghapus akunnya
- **THEN** sistem menolak penghapusan
