# Spec Delta

## Purpose

Memungkinkan admin mengendalikan aplikasi mobile yang sudah terpasang lewat versi minimum dan maintenance mode.

## ADDED Requirements

### Requirement: Konfigurasi publik aplikasi
Aplikasi SHALL dapat mengambil versi minimum, versi terbaru, tautan toko per platform, dan status maintenance tanpa autentikasi.

#### Scenario: Aplikasi dibuka
- **WHEN** aplikasi meminta konfigurasi untuk platformnya
- **THEN** respons memuat nilai terbaru untuk platform tersebut

### Requirement: Pengelolaan konfigurasi
Admin SHALL dapat mengubah konfigurasi aplikasi dari panel. Versi SHALL berformat semantik dan versi minimum MUST NOT melebihi versi terbaru.

#### Scenario: Versi tidak konsisten
- **WHEN** admin menyimpan versi minimum yang lebih tinggi daripada versi terbaru
- **THEN** sistem menolak perubahan

### Requirement: Maintenance mode
Saat maintenance mode aktif, sistem SHALL menolak endpoint `/api/v1` dengan 503 dan pesan maintenance, kecuali konfigurasi aplikasi dan health check. Panel admin SHALL tetap berfungsi.

#### Scenario: Maintenance aktif
- **WHEN** admin mengaktifkan maintenance mode
- **THEN** aplikasi menerima 503 beserta pesan yang ditetapkan admin
- **AND** admin tetap dapat login dan menonaktifkannya
