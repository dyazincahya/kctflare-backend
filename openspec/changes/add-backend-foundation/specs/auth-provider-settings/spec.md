# Spec Delta

## Purpose

Memungkinkan admin mengatur login Google dari panel tanpa mengubah kode atau melakukan deploy ulang.

## ADDED Requirements

### Requirement: Konfigurasi Google dari panel
Admin SHALL dapat melihat dan mengubah client ID Google untuk Web, Android, dan iOS, serta mengaktifkan atau menonaktifkan login Google.

#### Scenario: Mengaktifkan Google
- **WHEN** admin menyimpan minimal satu client ID valid dan mengaktifkan Google
- **THEN** login Google tersedia paling lambat 60 detik kemudian tanpa deploy ulang

#### Scenario: Konfigurasi belum lengkap
- **WHEN** admin mengaktifkan Google tanpa client ID
- **THEN** sistem menolak dan menjelaskan field yang kurang

### Requirement: Email Google harus terverifikasi
Sistem SHALL menolak ID token yang emailnya belum diverifikasi Google tanpa menyimpan akun, dan MUST NOT menyimpan ID token.

#### Scenario: Email belum diverifikasi Google
- **WHEN** ID token valid menyatakan email belum terverifikasi
- **THEN** login ditolak dan tidak ada akun yang dibuat

### Requirement: Nonaktif secara default
Login Google SHALL nonaktif pada instalasi baru.

#### Scenario: Instalasi baru
- **WHEN** sistem baru dipasang
- **THEN** panel menampilkan Google sebagai nonaktif
- **AND** login Google ditolak

### Requirement: Metode login dapat diketahui aplikasi
Aplikasi SHALL dapat mengambil daftar metode login yang aktif tanpa autentikasi.

#### Scenario: Menampilkan tombol Google
- **WHEN** aplikasi meminta daftar metode login
- **THEN** respons menyatakan status Google beserta client ID yang diperlukan aplikasi

### Requirement: Sesi bertahan saat provider dinonaktifkan
Menonaktifkan Google SHALL mencegah login baru tanpa mencabut sesi yang sudah ada.

#### Scenario: Pengguna Google sedang login
- **WHEN** admin menonaktifkan Google
- **THEN** sesi yang ada tetap berlaku sampai kedaluwarsa atau dicabut
