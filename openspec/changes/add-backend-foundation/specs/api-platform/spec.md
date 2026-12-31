# Spec Delta

## Purpose

Menetapkan kontrak umum yang dipakai semua endpoint agar aplikasi mobile yang sudah terpasang dapat mengandalkan perilaku API yang stabil.

## ADDED Requirements

### Requirement: API berversi
Endpoint untuk aplikasi mobile SHALL tersedia di bawah prefix versi mayor `/api/v1`. Endpoint autentikasi SHALL tersedia di bawah `/api/auth`.

#### Scenario: Memanggil endpoint berversi
- **WHEN** klien memanggil endpoint yang ada di bawah `/api/v1`
- **THEN** sistem memprosesnya sesuai kontrak versi 1

#### Scenario: Endpoint tidak dikenal
- **WHEN** klien memanggil path `/api/*` yang tidak ada
- **THEN** sistem mengembalikan 404 dalam format error standar, bukan halaman panel admin

### Requirement: Format error seragam
Error dari `/api/v1` dan `/api/admin` SHALL berupa JSON berisi kode error yang stabil, pesan, dan request ID. Respons MUST NOT memuat stack trace, query, atau secret.

#### Scenario: Error internal
- **WHEN** terjadi kesalahan tak terduga
- **THEN** sistem mengembalikan 500 dengan kode generik dan request ID
- **AND** detail kesalahan hanya tercatat di log server

### Requirement: Validasi input
Sistem SHALL memvalidasi body, query, dan parameter path sebelum memprosesnya.

#### Scenario: Input tidak valid
- **WHEN** klien mengirim field yang tidak sesuai kontrak
- **THEN** sistem mengembalikan 400 yang menyebutkan field bermasalah
- **AND** tidak ada data yang berubah

### Requirement: Request ID
Setiap respons API SHALL menyertakan request ID unik yang juga tercatat di log.

#### Scenario: Menelusuri request
- **WHEN** klien menerima respons API
- **THEN** header respons memuat request ID yang dapat dicari di log

### Requirement: Rate limit umum
Sistem SHALL membatasi laju request API per pengguna, atau per alamat klien jika belum login. Batas ini bersifat perkiraan.

#### Scenario: Batas terlampaui
- **WHEN** klien terus mengirim request jauh di atas batas
- **THEN** sistem mengembalikan 429 dalam format error standar

### Requirement: Health check
Sistem SHALL menyediakan health check publik yang memeriksa konfigurasi wajib dan koneksi database tanpa membuka detail internal.

#### Scenario: Sistem sehat
- **WHEN** health check dipanggil dan semua dependensi siap
- **THEN** sistem mengembalikan 200

#### Scenario: Dependensi bermasalah
- **WHEN** database tidak dapat diakses atau secret wajib tidak valid
- **THEN** sistem mengembalikan 503 tanpa nilai secret

### Requirement: Dokumentasi API
Sistem SHALL menghasilkan dokumen OpenAPI untuk endpoint `/api/v1` dari kontrak yang sama dengan validasi.

#### Scenario: Mengambil dokumen
- **WHEN** pengembang meminta dokumen OpenAPI
- **THEN** dokumen memuat semua endpoint `/api/v1` beserta skema request dan respons
