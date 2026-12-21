# Skenario Pengujian - Sprint 5

Seluruh skenario sudah otomatis: `npm test` (37 tes), `sql/03_verification.sql`, `sql/04_race_test.sh`, dan `sql/07_route_verification.sql`.

## A. Extranet penginapan & marketplace transportasi (#24)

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
| 20 | Inventory Locking mengecek, memotong, lalu mengembalikan stok | `availableQuota` berkurang lalu kembali | adapter #1, api #2 |
| 21 | Validasi paket Sprint 4 membaca kalender baru | Tanggal ditutup pemilik membuat paket tidak valid | adapter #2 (dilewati bila folder Sprint-4 tidak ada) |
| 22 | Oversell langsung lewat tabel | Ditolak `CHECK` database | SQL T10 |

## B. Kalkulator estimasi rute multi-moda (#29)

Data uji: CGK -> Silangit (pesawat 150 m, Rp1.000.000/pax) -> Parapat (mobil carter 90 m Rp400.000 kapasitas 4, atau bus 150 m Rp50.000/pax) -> Tomok (speedboat armada marketplace 30 m, Rp800.000/trip).

| No | Skenario | Hasil yang diharapkan | Tes |
|----|----------|------------------------|-----|
| 23 | Rute tiga ruas, 3 pax, tercepat | `pesawat > mobil > kapal`; durasi (150+90)+(90+10)+(30+30) = 400 menit; biaya 3x1.000.000 + 400.000 + 800.000; 2 transit | route #1, SQL R2 |
| 24 | Termurah vs tercepat | Rantai berbeda (bus vs mobil); termurah lebih murah dan lebih lama; pilihan yang menghasilkan rantai sama digabung ke satu label | route #2, SQL R3 |
| 25 | Jumlah unit mengikuti kapasitas | 5 pax = 2 mobil kapasitas 4; 13 pax = 2 speedboat kapasitas 12 (SQL memakai carter kapasitas 6: 5 pax = 1 unit, 7 pax = 2 unit) | route #3, SQL R4 |
| 26 | Filter moda dan batas transit | Moda tidak tersedia / transit melebihi batas -> 404 `NO_ROUTE` | route #4, SQL R5 |
| 27 | Ruas dua arah dan satu arah | Rute balik tersedia untuk dua arah; ruas satu arah tidak dapat dibalik | route #5, SQL R6 |
| 28 | Tanggal dengan harga khusus / armada ditutup / armada penuh | Harga kalender dipakai; ruas armada dilewati (`skipped`) lalu `NO_ROUTE` bila tidak ada alternatif | route #6, SQL R7 |
| 29 | Armada penuh pada tanggal tertentu, ada jalur lain | Rute beralih ke jalur alternatif (CGK -> Candirejo: pesawat > mobil berubah menjadi bus > kereta > jip) | route #11, SQL R8 |
| 30 | Tarif armada per jam dan per hari | Per jam: tarif x jam (durasi dibulatkan ke atas) x unit; per hari: 1 hari x unit | route #7 |
| 31 | Jarak/durasi tidak diisi, jalan kaki | Dihitung dari koordinat (haversine x faktor kelokan); jalan kaki gratis | route #8, SQL R1 |
| 32 | Input salah: asal = tujuan, simpul tak dikenal, pax 0 / pecahan, optimize/moda tak dikenal, tanggal 30 Feb / lampau, tarif ganda atau kosong, moda tidak sama dengan armada, koordinat di luar rentang, nama simpul ganda | 400 / 404 / 409 sesuai kontrak | route #9, SQL R9-R10 |
| 33 | Alur API: tambah simpul & ruas, daftar, estimasi dengan query string | 201 / 200; tanpa `x-owner-id` 401; `from` / `to` kosong 400; metode salah 405 | route #10 |
