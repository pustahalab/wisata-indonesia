# Sprint 5 - Extranet Penginapan Lokal, Marketplace Transportasi Lokal & Kalkulator Estimasi Rute Multi-Moda

**Epic:** Transportasi & Hotel | **Sprint:** 5 (08-15 Des 2026) | **Issue:** #24 (Extranet homestay, 13 poin), #29 (Kalkulator estimasi rute multi-moda, 8 poin)

## Target Sprint
Extranet homestay warga aktif, marketplace transportasi lokal siap, kalkulasi rute multi-moda berjalan, dan stok tidak bisa terjual ganda.

## User Story
1. Sebagai **pemilik homestay**, saya ingin mengatur kalender ketersediaan kamar (stok, harga khusus, tutup/buka tanggal),
   sehingga kamar saya dapat dipesan online sesuai kondisi sebenarnya. (#24)
2. Sebagai **pemilik armada lokal** (mobil/motor/bus/kapal/jip), saya ingin menawarkan rental dengan skema dan tarif yang jelas
   serta kalender unit per hari, sehingga armada saya dapat dipesan online. (#24)
3. Sebagai **wisatawan**, saya ingin tahu rute berantai dari kota asal sampai desa wisata (mis. pesawat -> mobil -> kapal)
   beserta perkiraan waktu dan biaya, sehingga saya bisa merencanakan perjalanan dari titik awal sampai titik akhir. (#29)

## Yang dikerjakan
| Kebutuhan | Hasil |
|---|---|
| Pemilik mengatur kalender kamar | Stok per tanggal, harga khusus per tanggal (akhir pekan/liburan), tutup/buka tanggal, untuk rentang tanggal sekaligus (atomik) |
| Pemilik menawarkan armada | Armada mobil/motor/bus/kapal/jip, skema sewa (dengan sopir, lepas kunci, per rute), satuan harga (per jam/hari/trip), kalender unit per hari |
| Wisatawan memesan online | Pencarian penginapan (jumlah kamar otomatis = ceil(tamu / kapasitas), filter penginapan lokal) dan pencarian armada (termurah dulu); harga dihitung dari kalender |
| Tidak ada overbooking | Reservasi atomik: semua malam/hari harus tersedia atau tidak ada yang terpotong. Idempoten per `booking_ref`. Di SQL memakai `SELECT ... FOR UPDATE` |
| Estimasi rute multi-moda | Rantai ruas pesawat/kereta/bus/mobil/jip/motor/kapal/jalan kaki dari simpul asal ke tujuan. Tiga pilihan urutan (tercepat, termurah, transit paling sedikit), batas transit, filter moda, total waktu (termasuk waktu tunggu per ruas) dan total biaya |
| Rute memakai armada marketplace | Ruas dapat ditautkan ke armada lokal: harga mengikuti kalender, armada penuh/ditutup dilewati dan rute beralih ke alternatif |
| Tidak mengubah tabel yang sudah ada | Migrasi SQL bersifat tambahan; antarmuka Inventory Locking dan validasi paket Sprint 4 tersedia di `src/adapter.js` |

## Isi folder
| Berkas | Fungsi |
|---|---|
| `sql/01_extranet_calendar.sql` | Migrasi: kolom baru, `room_calendar`, `transport_calendar`, tabel reservasi, fungsi `fn_*` (set kalender, reserve, cancel, search) |
| `sql/02_seed.sql` | Data contoh (homestay Candirejo, jip, speedboat, mobil) |
| `sql/03_verification.sql` | 40+ asersi kalender & reservasi (dalam transaksi, di-rollback) |
| `sql/04_race_test.sh` | 10 sesi PostgreSQL paralel berebut 1 kamar dan 1 unit terakhir |
| `sql/05_route_calculator.sql` | Tabel `route_mode_profiles`, `route_nodes`, `route_segments`; fungsi `fn_haversine_km`, `fn_route_edges`, `fn_estimate_route` |
| `sql/06_route_seed.sql` | Jaringan rute contoh (Jakarta - Samosir, Jakarta - Candirejo), tertaut ke armada di `02_seed.sql` |
| `sql/07_route_verification.sql` | 40+ asersi kalkulator rute (dalam transaksi, di-rollback) |
| `src/accommodation.js`, `src/transport.js` | Logika bisnis kalender, harga, pencarian, reservasi |
| `src/route.js` | Kalkulator rute: graf simpul/ruas, harga & durasi per ruas, pencarian rute terbaik |
| `src/api.js`, `src/server.js` | REST API + penyajian UI (tanpa dependensi, Node 20+) |
| `src/adapter.js` | Antarmuka Inventory Locking (`/inventory/*`) dan pembaca kalender untuk validasi paket Sprint 4 |
| `public/index.html` | UI: kalender bulanan (pilih rentang tanggal, ubah stok/harga/tutup), daftar armada, kalkulator estimasi rute |
| `test/` | 37 tes otomatis (unit, integrasi API, antarmuka inventaris, kalkulator rute) |
| `api_contract.md`, `skenario_pengujian.md` | Kontrak endpoint dan skenario uji |

## Cara menjalankan
```bash
# Aplikasi & UI (tanpa instalasi paket)
npm start                   # http://localhost:3004  (owner demo: owner-demo; SEED=0 untuk kosong)
npm test                    # 37 tes

# Database (PostgreSQL 13+)
psql -d nusantarago -f "../Sprint 1/akomodasi & transportasi.sql"   # prasyarat
psql -d nusantarago -f sql/01_extranet_calendar.sql
psql -d nusantarago -f sql/02_seed.sql
psql -d nusantarago -f sql/03_verification.sql                      # -> SEMUA PENGUJIAN SQL LULUS
PSQL="psql -d nusantarago" ./sql/04_race_test.sh                    # -> RACE TEST LULUS
psql -d nusantarago -f sql/05_route_calculator.sql
psql -d nusantarago -f sql/06_route_seed.sql
psql -d nusantarago -f sql/07_route_verification.sql                # -> SEMUA PENGUJIAN RUTE LULUS
```
Satu tes integrasi (`validatePackage`) membaca `../../Sprint-4/package_validation.js`; bila folder ini dijalankan sendirian tes itu dilewati (skip), selebihnya tetap berjalan.

## Model data
```mermaid
erDiagram
  accommodations ||--o{ accommodation_rooms : punya
  accommodation_rooms ||--o{ room_calendar : "override per tanggal"
  accommodation_rooms ||--o{ room_reservations : dipesan
  transport_services ||--o{ transport_calendar : "override per tanggal"
  transport_services ||--o{ transport_reservations : dipesan
  route_nodes ||--o{ route_segments : "asal / tujuan"
  route_mode_profiles ||--o{ route_segments : "profil moda"
  transport_services ||--o{ route_segments : "ruas berarmada (opsional)"
```
`room_calendar`/`transport_calendar` hanya berisi baris untuk tanggal yang pernah diubah atau dipesan. Tanggal lain
mengikuti default tipe kamar (`total_rooms`, `base_price`) atau armada (`units_total`, `base_price`). Tiga lapis pengaman oversell:
logika aplikasi, fungsi SQL dengan row lock, dan `CHECK (booked <= total)` di tabel.

## Cara kerja kalkulator rute
1. **Simpul** (`route_nodes`): bandara, pelabuhan, stasiun, terminal, desa, destinasi, penginapan, lengkap dengan koordinat.
2. **Ruas** (`route_segments`): simpul asal -> tujuan dengan satu moda. Dua arah secara bawaan. Tarif salah satu dari:
   `fare_per_pax` (pesawat/kereta/bus), `fare_per_vehicle` + `capacity` (carter), atau `transport_id` (armada marketplace). Jalan kaki gratis.
3. **Jarak & durasi.** Bila tidak diisi: jarak = haversine x faktor kelokan moda (dibulatkan 0,1 km), durasi = jarak / kecepatan moda.
   Nilai `distance_km` / `duration_min` dapat diisi dari hasil Distance Matrix (lihat `Sprint 1/maps/distance.js`) untuk ruas darat.
4. **Waktu tunggu** per ruas (check-in bandara, antre kapal, dsb.) ditambahkan ke durasi:

   | Moda | Kecepatan | Faktor kelokan | Waktu tunggu |
   |---|---|---|---|
   | pesawat | 700 km/jam | 1,05 | 90 menit |
   | kereta | 80 | 1,20 | 30 |
   | bus | 45 | 1,30 | 20 |
   | mobil | 40 | 1,30 | 10 |
   | jip | 25 | 1,30 | 10 |
   | motor | 40 | 1,30 | 5 |
   | kapal | 25 | 1,15 | 30 |
   | jalan kaki | 4,5 | 1,20 | 0 |

5. **Biaya.** `per_pax`: tarif x pax. Carter / armada: `units = ceil(pax / kapasitas)`, biaya = tarif x units.
   Armada `per_hour` dikalikan jam (durasi ruas dibulatkan ke atas, maks. 24), `per_day` dihitung 1 hari, `per_trip` 1 trip.
6. **Tanggal (opsional).** Bila diisi, ruas armada memakai harga kalender hari itu; armada yang ditutup atau unitnya kurang dilewati
   (muncul di `skipped`) dan rute otomatis beralih ke alternatif. Tanpa tanggal, armada dihitung dengan harga dasar.
7. **Pencarian.** Node.js memakai Dijkstra pada state (simpul, jumlah ruas) dengan batas transit; SQL menelusuri jalur sederhana
   dengan recursive CTE. Hasil keduanya sama pada data contoh (CGK -> Tomok, 4 pax: tercepat 6 j 40 m / Rp7.050.000, termurah 9 j 40 m / Rp5.640.000).
   Respons memuat rute utama sesuai `optimize` dan alternatif dari dua pilihan lain bila rantainya berbeda.

Contoh rantai: `Bandara Soekarno-Hatta -> (pesawat) Bandara Silangit -> (mobil carter) Pelabuhan Ajibata -> (speedboat marketplace) Tomok, Samosir`.

## Keputusan desain
1. **Skema acuan = tabel Sprint 1** (`room_id`, `room_type`, `transport_id`, ...). Migrasi hanya menambah kolom
   (`owner_partner_id`, `local_owned`, `units_total`, `route`) dan tidak mengubah kolom lama.
2. **Kalender ini adalah sumber kebenaran ketersediaan.** Modul lain (bundling paket, validasi paket) cukup membaca `fn_room_calendar()` / `fn_transport_calendar()`.
3. `accommodation_rooms.available_rooms` diperbarui otomatis (sisa kamar malam ini) oleh fungsi reservasi dan kalender,
   sehingga query lama yang membacanya tetap benar.
4. **Inventory Locking.** `itemType` `accommodation`/`transport` pada `/inventory/*` (lihat `adapter.js`). Lock 15 menit (Redis Redlock) berada di layanan Inventory Locking;
   modul ini memotong stok saat `consume` (pembayaran terkonfirmasi) dan mengembalikannya saat `restore` (refund / lock kedaluwarsa).
5. Alias `self_drive` (dokumen arsitektur) diterima dan disimpan sebagai `without_driver` (skema Sprint 1).
6. Profil moda disimpan di tabel `route_mode_profiles` (SQL) dan konstanta `MODES` (`src/route.js`) dengan nilai yang sama.

## Batasan yang disengaja
- Penyimpanan API Node masih di memori (untuk demo dan uji logika). Persistensi produksi memakai fungsi SQL di `sql/` dengan logika yang sama.
- Autentikasi sementara memakai header `x-owner-id`. Ganti dengan middleware JWT saat integrasi.
- Tarif dan durasi ruas publik (pesawat/kereta/bus) adalah data acuan yang dimasukkan pengelola, bukan jadwal real-time maskapai/operator.
  Hasil estimasi ditandai indikatif.
- Penelusuran rekursif SQL cocok untuk jaringan regional (puluhan simpul, maks. 7 ruas). Jaringan yang jauh lebih besar perlu indeks rute terhitung (materialized) atau pencarian di sisi aplikasi.
