# Spec Delta

## Purpose

Mengirim email sistem secara andal lewat beberapa akun SMTP dan Resend yang dikelola admin, dengan perpindahan otomatis saat provider bermasalah.

## ADDED Requirements

### Requirement: Pengelolaan akun provider
Admin SHALL dapat menambah, mengubah, menghapus, mengaktifkan, dan mengurutkan beberapa akun SMTP dan Resend, termasuk alamat pengirim serta batas harian dan bulanan opsional.

#### Scenario: Menambah beberapa akun
- **WHEN** admin menyimpan satu akun Resend dan dua akun SMTP
- **THEN** ketiganya tampil sesuai urutan prioritas dan berlaku tanpa deploy ulang

#### Scenario: Port tidak didukung
- **WHEN** admin menyimpan akun SMTP dengan port 25
- **THEN** sistem menolak dan menyarankan port 465 atau 587

### Requirement: Kerahasiaan kredensial
Password SMTP dan API key SHALL disimpan terenkripsi dan MUST NOT dikembalikan oleh API, ditulis ke log, atau dicatat di audit log.

#### Scenario: Melihat akun tersimpan
- **WHEN** admin membuka akun provider
- **THEN** panel hanya menyatakan bahwa kredensial sudah tersimpan

#### Scenario: Mengubah tanpa mengisi kredensial
- **WHEN** admin mengubah prioritas tanpa mengisi ulang kredensial
- **THEN** kredensial yang tersimpan tetap dipakai

### Requirement: Pemilihan provider
Sistem SHALL mengirim lewat akun aktif berprioritas tertinggi yang sehat dan belum mencapai batas kuotanya.

#### Scenario: Batas lokal tercapai
- **WHEN** akun prioritas pertama mencapai batas harian yang ditetapkan admin
- **THEN** email berikutnya dikirim lewat akun berikutnya yang memenuhi syarat

### Requirement: Failover otomatis
Sistem SHALL berpindah ke akun berikutnya jika akun kehabisan kuota, tidak dapat dihubungi, mengalami gangguan, atau kredensialnya ditolak.

#### Scenario: Kuota provider habis
- **WHEN** provider menyatakan kuotanya habis
- **THEN** akun itu dilewati sampai periode kuotanya berganti
- **AND** email yang sama dikirim lewat akun berikutnya

#### Scenario: Kredensial ditolak
- **WHEN** provider menolak kredensial
- **THEN** akun itu dilewati dan panel menampilkan bahwa akun perlu diperbaiki

#### Scenario: Penerima ditolak
- **WHEN** provider menolak alamat penerima secara permanen
- **THEN** sistem menandai email gagal tanpa mencoba akun lain

### Requirement: Kepatuhan batas Resend
Sistem MUST NOT berpindah antar-akun Resend untuk melewati kuota atau batas laju Resend.

#### Scenario: Kuota Resend habis
- **WHEN** satu akun Resend kehabisan kuota dan ada akun Resend lain yang aktif
- **THEN** semua akun Resend dilewati selama kuota itu habis
- **AND** sistem memakai akun SMTP yang memenuhi syarat

#### Scenario: Batas laju Resend
- **WHEN** Resend membalas bahwa request terlalu cepat
- **THEN** sistem menunggu lalu mencoba lagi lewat akun yang sama

### Requirement: Pengiriman asinkron
Pengiriman email SHALL tidak menahan respons request pengguna, dan kegagalan sementara SHALL dicoba ulang secara terbatas.

#### Scenario: Semua provider gagal sementara
- **WHEN** tidak ada akun yang dapat mengirim
- **THEN** email dicoba ulang dengan jeda
- **AND** ditandai gagal setelah batas percobaan atau setelah kodenya kedaluwarsa

### Requirement: Pencegahan pengiriman ganda
Sistem SHALL tidak mengirim ulang email yang sudah diketahui terkirim. Jika hasil pengiriman tidak pasti, percobaan ulang SHALL dibatasi.

#### Scenario: Tugas diproses dua kali
- **WHEN** tugas untuk email yang sudah terkirim diproses kembali
- **THEN** sistem tidak mengirim email lagi

### Requirement: Email percobaan
Admin SHALL dapat mengirim email percobaan lewat akun tertentu tanpa failover.

#### Scenario: Tes gagal
- **WHEN** email percobaan gagal
- **THEN** panel menampilkan jenis kegagalan tanpa membuka kredensial

### Requirement: Riwayat dan pemakaian
Admin SHALL dapat melihat status email, akun pengirim, percobaan, dan pemakaian kuota. Riwayat MUST NOT memuat isi email atau kode sekali pakai.

#### Scenario: Melihat hasil failover
- **WHEN** email terkirim lewat akun cadangan
- **THEN** riwayat menampilkan akun yang gagal, alasannya, dan akun yang berhasil

### Requirement: Retensi riwayat email
Sistem SHALL menghapus riwayat email secara otomatis setelah 90 hari.

#### Scenario: Riwayat kedaluwarsa
- **WHEN** email berumur lebih dari 90 hari
- **THEN** pembersihan terjadwal berikutnya menghapusnya beserta catatan percobaannya

### Requirement: Peringatan email belum siap
Panel SHALL menampilkan peringatan jika tidak ada akun provider yang dapat dipakai.

#### Scenario: Instalasi baru
- **WHEN** admin membuka panel sebelum mengatur provider email
- **THEN** panel menyatakan bahwa pendaftaran email dan reset password belum berfungsi
