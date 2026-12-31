# Spec Delta

## Purpose

Memungkinkan pemilik memasang dan memperbarui backend di akun Cloudflare miliknya tanpa menyiapkan resource secara manual.

## ADDED Requirements

### Requirement: Deploy satu klik
Repositori SHALL menyediakan tombol Deploy to Cloudflare yang memasang API, panel admin, database, dan antrean tanpa perintah terminal. Input rahasia yang wajib diisi SHALL hanya satu secret aplikasi.

#### Scenario: Instalasi baru
- **WHEN** pemilik menekan tombol, mengisi secret aplikasi, dan menyelesaikan proses deploy
- **THEN** health check mengembalikan 200
- **AND** admin default dapat login ke panel

### Requirement: Secret aplikasi aman
Sistem SHALL menolak beroperasi jika secret aplikasi kosong, kurang dari 32 karakter, atau masih berupa nilai contoh dari repositori.

#### Scenario: Memakai nilai contoh
- **WHEN** aplikasi di-deploy dengan secret contoh
- **THEN** endpoint selain health check mengembalikan 503
- **AND** log menjelaskan secret yang harus diganti tanpa menampilkan nilainya

### Requirement: Migrasi otomatis
Setiap deploy SHALL menerapkan migrasi database yang belum dijalankan sebelum versi aplikasi baru melayani traffic.

#### Scenario: Migrasi gagal
- **WHEN** migrasi gagal
- **THEN** deploy berhenti dan versi lama tetap melayani traffic

### Requirement: Konfigurasi setelah instalasi
Provider email, login Google, dan akses metrik SHALL dapat dikonfigurasi dari panel tanpa deploy ulang.

#### Scenario: Instalasi tanpa layanan eksternal
- **WHEN** backend dipasang tanpa konfigurasi email, Google, dan metrik
- **THEN** deploy tetap berhasil dan panel menunjukkan bagian yang belum dikonfigurasi
