# Sprint 5 - Extranet Penginapan Lokal (Kalender Kamar) & Marketplace Transportasi Lokal (Squad 4)

**Epic:** Transportasi & Hotel | **Pemimpin Skuad:** Hesekiel Andhika Nainggolan | **Sprint:** 5 (08-15 Des 2026)

## User Story
Sebagai Pemilik Homestay & Rental Armada Lokal, saya ingin mengatur kalender ketersediaan kamar dan menawarkan
rental kendaraan (mobil/kapal/jip), sehingga layanan homestay dan transportasi saya dapat dipesan secara online oleh wisatawan.

## Yang dikerjakan
| Kebutuhan | Hasil |
|---|---|
| Pemilik mengatur kalender kamar | Stok per tanggal, harga khusus per tanggal (akhir pekan/liburan), tutup/buka tanggal, untuk rentang tanggal sekaligus (atomik) |
| Pemilik menawarkan armada | Armada mobil/motor/bus/kapal/jip, skema sewa (dengan sopir, lepas kunci, per rute), satuan harga (per jam/hari/trip), kalender unit per hari |
| Wisatawan memesan online | Pencarian penginapan (jumlah kamar otomatis = ceil(tamu / kapasitas), filter penginapan lokal) dan pencarian armada (termurah dulu), harga dihitung dari kalender |
| Tidak ada overbooking | Reservasi atomik: semua malam/hari harus tersedia atau tidak ada yang terpotong. Idempoten per `booking_ref`. Di SQL memakai `SELECT ... FOR UPDATE` |
| Tidak merusak squad lain | Migrasi SQL bersifat tambahan; adapter ke Squad 5 (#30) dan ke validasi paket Sprint 4 |

## Isi folder
| Berkas | Fungsi |
|---|---|
| `sql/01_extranet_calendar.sql` | Migrasi: kolom baru, `room_calendar`, `transport_calendar`, tabel reservasi, fungsi `fn_*` (set kalender, reserve, cancel, search) |
| `sql/02_seed.sql` | Data contoh (homestay Candirejo, jip, speedboat, mobil) |
| `sql/03_verification.sql` | 30+ asersi di database (dalam transaksi, di-rollback) |
| `sql/04_race_test.sh` | 10 sesi PostgreSQL paralel berebut 1 kamar dan 1 unit terakhir |
| `src/accommodation.js`, `src/transport.js` | Logika bisnis kalender, harga, pencarian, reservasi |
| `src/api.js`, `src/server.js` | REST API + penyajian UI (tanpa dependensi, Node 20+) |
| `src/adapter.js` | Jembatan ke Squad 5 (Inventory Lock) dan ke `package_validation.js` Sprint 4 |
| `public/index.html` | UI extranet: kalender bulanan, pilih rentang tanggal, ubah stok/harga/tutup |
| `test/` | 26 tes otomatis (unit, integrasi API, adapter) |
| `api_contract.md`, `skenario_pengujian.md` | Kontrak endpoint dan skenario uji |

## Cara menjalankan
```bash
# Aplikasi & UI (tanpa instalasi paket)
npm start                   # http://localhost:3004  (owner demo: owner-demo; SEED=0 untuk kosong)
npm test                    # 26 tes

# Database (PostgreSQL 13+)
psql -d nusantarago -f "../Sprint 1/akomodasi & transportasi.sql"   # prasyarat
psql -d nusantarago -f sql/01_extranet_calendar.sql
psql -d nusantarago -f sql/02_seed.sql
psql -d nusantarago -f sql/03_verification.sql                      # -> SEMUA PENGUJIAN SQL LULUS
PSQL="psql -d nusantarago" ./sql/04_race_test.sh                    # -> RACE TEST LULUS
```
Port 3004 dipilih karena 3001-3003 dipakai Squad 5.

## Model data
```mermaid
erDiagram
  accommodations ||--o{ accommodation_rooms : punya
  accommodation_rooms ||--o{ room_calendar : "override per tanggal"
  accommodation_rooms ||--o{ room_reservations : dipesan
  transport_services ||--o{ transport_calendar : "override per tanggal"
  transport_services ||--o{ transport_reservations : dipesan
```
`room_calendar`/`transport_calendar` hanya berisi baris untuk tanggal yang pernah diubah atau dipesan. Tanggal lain
mengikuti default tipe kamar (`total_rooms`, `base_price`) atau armada (`units_total`, `base_price`). Tiga lapis pengaman oversell:
logika aplikasi, fungsi SQL dengan row lock, dan `CHECK (booked <= total)` di tabel.

## Keputusan desain yang perlu diketahui squad lain
1. **Skema acuan = tabel Sprint 1 Squad 4** (`room_id`, `room_type`, `transport_id`, ...), karena Squad 1 (#21) sudah membacanya.
   Migrasi hanya menambah kolom (`owner_partner_id`, `local_owned`, `units_total`, `route`) dan tidak mengubah kolom lama.
2. **Squad 3 (#23)** menulis `room_availability_calendar` memakai skema berbeda (`accommodation_rooms.id`, `room_name`). Skema Squad 3 Sprint 1
   dan Squad 4 Sprint 1 memakai nama tabel sama dengan kolom berbeda, jadi keduanya tidak bisa dimuat ke satu database apa adanya.
   Perlu rapat Scrum of Scrums untuk memilih satu. Kalender Sprint 5 ini adalah sumber kebenaran ketersediaan; Squad 3 cukup membaca `fn_room_calendar()`.
3. **Squad 1 (#21)** memakai `accommodation_rooms.available_rooms`. Kolom itu kini diperbarui otomatis (sisa kamar malam ini) oleh fungsi reservasi dan kalender.
4. **Squad 5 (#30)** memakai `itemType` `accommodation`/`transport`. Lihat `adapter.js` dan endpoint `/inventory/*`. Lock Redis 15 menit tetap tanggung jawab Squad 5;
   modul ini yang memotong stok saat `confirm` dan mengembalikannya saat `release`/refund.
5. Alias `self_drive` (dokumen arsitektur) diterima dan disimpan sebagai `without_driver` (Sprint 1 Squad 4).

## Batasan yang disengaja
- Penyimpanan API Node masih di memori (untuk demo dan uji logika). Persistensi produksi memakai fungsi SQL di `sql/` dengan logika yang sama.
- Autentikasi sementara memakai header `x-owner-id`. Ganti dengan middleware JWT Squad 5 Sprint 1 saat integrasi.
- Kalkulator rute multi-moda (#29) tidak termasuk dalam cakupan ini.
