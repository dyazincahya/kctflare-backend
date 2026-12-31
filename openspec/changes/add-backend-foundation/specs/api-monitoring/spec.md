# Spec Delta

## Purpose

Memberi admin gambaran penggunaan dan kesehatan API langsung dari panel.

## ADDED Requirements

### Requirement: Pencatatan metrik
Sistem SHALL mencatat pola route, metode, status, dan durasi setiap request API. Metrik MUST NOT memuat body, token, email, atau nilai parameter path.

#### Scenario: Request dengan ID pengguna
- **WHEN** klien memanggil route yang memuat ID
- **THEN** metrik mencatat pola route, bukan ID sebenarnya

#### Scenario: Pencatatan gagal
- **WHEN** metrik tidak dapat dicatat
- **THEN** respons kepada klien tidak terpengaruh

### Requirement: Dashboard metrik
Admin SHALL dapat melihat jumlah request, tingkat error, dan latency untuk 24 jam, 7 hari, dan 30 hari, serta endpoint dengan error terbanyak.

#### Scenario: Melihat error
- **WHEN** admin memilih rentang 24 jam
- **THEN** dashboard menampilkan metrik rentang itu dan endpoint dengan error terbanyak

### Requirement: Konfigurasi akses metrik
Admin SHALL dapat mengisi kredensial baca metrik dari panel. Kredensial SHALL disimpan terenkripsi dan tidak ditampilkan kembali.

#### Scenario: Belum dikonfigurasi
- **WHEN** kredensial metrik belum diisi
- **THEN** dashboard menampilkan panduan pengisian
- **AND** ringkasan pengguna dan email tetap tampil

### Requirement: Ringkasan operasional
Dashboard SHALL menampilkan jumlah pengguna, pendaftaran terbaru, status provider email, dan email gagal.

#### Scenario: Provider bermasalah
- **WHEN** akun provider email dilewati karena gangguan
- **THEN** dashboard menampilkan akun dan alasannya
