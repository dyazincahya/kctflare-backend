# Spec Delta

## Purpose

Memungkinkan admin menemukan pengguna dan mengendalikan akses mereka dari panel.

## ADDED Requirements

### Requirement: Daftar pengguna
Admin SHALL dapat melihat daftar pengguna secara berhalaman, mencari berdasarkan nama atau email, dan memfilter berdasarkan role serta status.

#### Scenario: Mencari pengguna
- **WHEN** admin mencari sebagian email
- **THEN** sistem mengembalikan pengguna yang cocok beserta jumlah totalnya

### Requirement: Pembuatan dan perubahan pengguna
Admin SHALL dapat membuat pengguna serta mengubah nama dan role pengguna.

#### Scenario: Mengubah role
- **WHEN** admin mengubah role pengguna menjadi `admin`
- **THEN** hak akses baru berlaku pada request berikutnya

### Requirement: Blokir pengguna
Admin SHALL dapat memblokir pengguna dengan alasan dan masa berlaku opsional, serta membuka blokirnya.

#### Scenario: Pengguna diblokir
- **WHEN** admin memblokir pengguna
- **THEN** semua sesi pengguna itu dicabut dan login berikutnya ditolak

### Requirement: Pencabutan sesi oleh admin
Admin SHALL dapat melihat sesi pengguna dan mencabut satu atau semua sesi. Panel MUST NOT menampilkan token sesi.

#### Scenario: Mencabut semua sesi
- **WHEN** admin mencabut semua sesi seorang pengguna
- **THEN** token lama pengguna itu ditolak pada request berikutnya

### Requirement: Admin terakhir dilindungi
Sistem SHALL menolak tindakan yang membuat instalasi tidak memiliki admin aktif.

#### Scenario: Menurunkan admin terakhir
- **WHEN** admin mencoba menurunkan role, memblokir, atau menghapus admin aktif terakhir
- **THEN** sistem menolak dan akun tidak berubah
