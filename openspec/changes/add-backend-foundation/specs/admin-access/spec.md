# Spec Delta

## Purpose

Memberi pemilik instalasi akses awal ke panel admin dan memastikan hanya admin yang sah dapat memakai fungsi pengelolaan.

## ADDED Requirements

### Requirement: Admin default
Instalasi baru SHALL memiliki tepat satu admin dengan username `admin` dan password `admin123`.

#### Scenario: Login pertama
- **WHEN** pemilik login dengan `admin` dan `admin123` pada instalasi baru
- **THEN** login berhasil dan panel langsung meminta penggantian password

#### Scenario: Deploy ulang
- **WHEN** versi baru di-deploy ke instalasi yang sudah ada
- **THEN** akun dan password admin yang ada tidak berubah
- **AND** admin default yang sudah dihapus tidak dibuat kembali

### Requirement: Penggantian password wajib
Selama password default belum diganti, server SHALL menolak semua fungsi admin selain melihat sesi sendiri, mengganti password, dan logout. Password baru MUST NOT sama dengan password default.

#### Scenario: Memanggil API langsung
- **WHEN** admin dengan password default memanggil endpoint pengelolaan tanpa lewat panel
- **THEN** server menolak dengan kode yang menyatakan password wajib diganti

#### Scenario: Password diganti
- **WHEN** admin menetapkan password baru yang valid
- **THEN** semua sesi lain admin itu dicabut dan akses pengelolaan terbuka

### Requirement: Identitas admin dapat diubah
Admin SHALL dapat mengubah username dan email akunnya. Email baru SHALL baru berlaku setelah dikonfirmasi dengan kode yang dikirim ke alamat itu. Panel SHALL mengingatkan admin selama email akun masih berupa placeholder instalasi.

#### Scenario: Mengganti email
- **WHEN** admin meminta penggantian email
- **THEN** kode dikirim ke alamat baru dan email lama tetap berlaku
- **AND** email berganti setelah kode yang benar dimasukkan

#### Scenario: Provider email belum siap
- **WHEN** admin meminta penggantian email tanpa provider email yang siap
- **THEN** sistem menolak dan menjelaskan bahwa provider email harus diatur dulu

#### Scenario: Email placeholder
- **WHEN** admin membuka panel dengan email placeholder
- **THEN** panel mengingatkan bahwa reset password lewat email belum dapat dipakai

### Requirement: Login panel khusus admin
Login panel SHALL menerima username atau email, dan SHALL hanya berhasil untuk akun dengan role `admin`.

#### Scenario: Pengguna biasa
- **WHEN** akun dengan role `user` mencoba login ke panel memakai username atau email
- **THEN** sistem menolak dengan error kredensial umum

#### Scenario: Pengguna dijadikan admin
- **WHEN** pengguna tanpa username dijadikan admin lalu login ke panel dengan emailnya
- **THEN** login berhasil

### Requirement: Otorisasi endpoint admin
Setiap endpoint `/api/admin` SHALL memeriksa sesi aktif dan role `admin` di server.

#### Scenario: Pengguna biasa
- **WHEN** pengguna dengan role `user` memanggil endpoint admin
- **THEN** sistem mengembalikan 403

#### Scenario: Tanpa sesi
- **WHEN** endpoint admin dipanggil tanpa sesi valid
- **THEN** sistem mengembalikan 401

### Requirement: Perlindungan sesi panel
Sesi panel di browser SHALL tidak dapat dibaca JavaScript, dan request yang mengubah data SHALL ditolak jika berasal dari situs lain.

#### Scenario: Request lintas situs
- **WHEN** situs lain mengirim request perubahan memakai browser admin
- **THEN** sistem menolak request tersebut
