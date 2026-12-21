# Skenario Pengujian - Sprint 5 Squad 4

Seluruh skenario di bawah sudah otomatis. `npm test` (26 tes), `sql/03_verification.sql`, dan `sql/04_race_test.sh`.

| No | Skenario | Hasil yang diharapkan | Tes |
|----|----------|------------------------|-----|
| 1 | Kalender belum diatur | Stok & harga mengikuti tipe kamar | accommodation #1 |
| 2 | Pemilik atur stok 2 dan harga Rp450.000 untuk 3 hari | Kalender menampilkan nilai baru; `price: null` kembali ke harga dasar | accommodation #2, SQL T2 |
| 3 | Bukan pemilik mengubah kalender | 403 `FORBIDDEN` | accommodation #3, api #3, SQL T3 |
| 4 | Input salah: to < from, tanggal 30 Feb, stok > kapasitas fisik, harga negatif/NaN, rentang > 366 hari, tanggal lampau | 400 | accommodation #4, SQL T3b-d |
| 5 | Kurangi stok / tutup tanggal yang sudah terpesan | 409 `BELOW_BOOKED` / `HAS_BOOKINGS` | accommodation #5, SQL T5 |
| 6 | Ubah rentang 24-27, tanggal 26 sudah terpesan | Seluruh perubahan dibatalkan (atomik) | accommodation #6, SQL T5c |
| 7 | Harga menginap 2 malam, satu malam berharga khusus | Total = jumlah harga per malam x kamar; malam checkout tidak dihitung | accommodation #7 |
| 8 | Reservasi, ulang dengan `booking_ref` sama, batal dua kali | Stok terpotong sekali, kembali sekali | accommodation #8, SQL T4/T6 |
| 9 | Salah satu malam penuh/ditutup | Reservasi gagal dan tidak ada malam yang terpotong | accommodation #9, SQL T7 |
| 10 | 10 permintaan serentak ke 1 kamar terakhir | Tepat 1 berhasil, 9 `NOT_AVAILABLE` | accommodation #10, `04_race_test.sh` (PostgreSQL asli) |
| 11 | Cari penginapan 5 tamu, kamar isi 2 | 3 kamar; filter lokal menyembunyikan hotel non-lokal; tipe yang ditutup tidak muncul | accommodation #12, SQL T8 |
| 12 | Daftarkan armada dengan skema/satuan tidak sah (per_route bukan per_trip, tanpa rute, jenis tidak dikenal, kapasitas 0) | 400 | transport #1, SQL T10b |
| 13 | Harga per hari / per trip / per jam; unit = ceil(pax/kapasitas) | Sesuai rumus; jam wajib 1-24 | transport #2-#4, SQL T9 |
| 14 | Kalender armada: harga akhir pekan, kurangi unit, tutup | Harga & ketersediaan mengikuti kalender | transport #5 |
| 15 | Reservasi armada multi-hari tidak cukup di salah satu hari | Gagal tanpa memotong hari lain | transport #6 |
| 16 | 8 permintaan serentak ke 1 unit terakhir | Tepat 1 berhasil | transport #7, `04_race_test.sh` |
| 17 | Pencarian marketplace | Filter jenis/skema, termurah dulu, armada penuh/ditutup tidak muncul | transport #8, SQL T9d-e |
| 18 | Alur API lengkap: daftar, atur kalender, cari, pesan, bentrok, batal | 201 / 200 / 409 sesuai kontrak | api #1-#2 |
| 19 | Tanpa `x-owner-id`, JSON rusak, rute tak dikenal, metode salah | 401, 400, 404, 405 | api #3 |
| 20 | Squad 5 mengunci lalu mengonfirmasi/membatalkan | `availableQuota` berkurang lalu kembali | adapter #1, api #2 |
| 21 | Validasi paket Sprint 4 membaca kalender baru | Tanggal ditutup pemilik membuat paket tidak valid | adapter #2 |
| 22 | Oversell langsung lewat tabel | Ditolak `CHECK` database | SQL T10 |
