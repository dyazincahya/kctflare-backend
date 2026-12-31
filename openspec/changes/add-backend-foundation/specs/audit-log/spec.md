# Spec Delta

## Purpose

Mencatat tindakan admin agar perubahan akses dan konfigurasi dapat ditelusuri ke pelakunya.

## ADDED Requirements

### Requirement: Pencatatan aksi admin
Sistem SHALL mencatat setiap perubahan oleh admin beserta pelaku, tindakan, target, waktu, alamat IP, dan request ID.

#### Scenario: Admin memblokir pengguna
- **WHEN** admin memblokir pengguna
- **THEN** audit log memuat pelaku, pengguna yang diblokir, dan waktunya

### Requirement: Audit tanpa data rahasia
Audit log MUST NOT memuat password, token, API key, atau kode sekali pakai.

#### Scenario: Kredensial provider diubah
- **WHEN** admin mengganti API key
- **THEN** audit log hanya menyatakan bahwa kredensial diganti

### Requirement: Melihat audit log
Admin SHALL dapat melihat audit log secara berhalaman dan memfilternya berdasarkan pelaku, tindakan, dan waktu. API MUST NOT menyediakan cara mengubah atau menghapus entri.

#### Scenario: Memfilter tindakan
- **WHEN** admin memfilter berdasarkan tindakan
- **THEN** sistem menampilkan entri yang cocok dari yang terbaru

### Requirement: Retensi audit log
Sistem SHALL menyimpan entri audit selama 365 hari lalu menghapusnya secara otomatis.

#### Scenario: Entri kedaluwarsa
- **WHEN** entri berumur lebih dari 365 hari
- **THEN** pembersihan terjadwal berikutnya menghapusnya
