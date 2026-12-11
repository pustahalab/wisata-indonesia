# Sprint 4 - Integrasi Relasi Package Items (Squad 4)

**Issue:** #19 | **Epic:** Integrasi Item Paket | **Story Point:** 5 | **Pemimpin Skuad:** Hesekiel Andhika Nainggolan

## User Story
Sebagai Sistem NusantaraGo, saya ingin menghubungkan paket tur dengan penginapan lokal dan armada
yang terlibat, sehingga ketersediaan komponen paket dapat divalidasi secara terpadu.

## Konteks Roadmap
Sprint 4 proyek (01-08 Des 2026): Mesin Pembuat Paket Tur (open/private trip) & Integrasi Gerbang Pembayaran (Midtrans/Xendit, Buku Besar Escrow). Kolom `trip_type` pada `tour_packages` membedakan open trip dan private trip. Bagian Regu 4 adalah fondasi
relasi item paket. Penguncian inventaris (Redis Redlock) ada di Sprint 5, sehingga belum dikerjakan di sini.

## Isi Folder
| File | Fungsi |
|------|--------|
| `schema_package_items.sql` | Skema PostgreSQL + PostGIS: paket -> item (destinasi, penginapan, armada), view gabungan, query radius |
| `seed_data.sql` | Data contoh untuk menguji relasi |
| `sample_data.json` | Data contoh format JSON untuk logika validasi |
| `package_validation.js` | Logika validasi ketersediaan terpadu |
| `escrow_ledger.sql` | Tabel bookings, payments, dan buku besar escrow double-entry + view audit keseimbangan |
| `payment_gateway.js` | Verifikasi webhook Midtrans (SHA512) & Xendit (callback token), status pembayaran, pencatatan escrow; 7 tes otomatis |
| `api_contract.md` | Kontrak endpoint `POST /api/packages/:id/validate` |
| `skenario_pengujian.md` | Skenario uji dan hasil yang diharapkan |

## Relasi (ERD)
```mermaid
erDiagram
  tour_packages ||--o{ package_items : memiliki
  destinations  ||--o{ package_items : dipakai
  lodgings      ||--o{ package_items : dipakai
  fleets        ||--o{ package_items : dipakai
  destinations  ||--o{ lodgings : dekat
  lodgings      ||--o{ lodging_availability : punya
  fleets        ||--o{ fleet_availability : punya
```

## Cara Kerja
1. `package_items` menghubungkan 1 paket ke banyak item. `item_type` menentukan jenis item
   (`destination`, `lodging`, `fleet`), dan constraint `chk_one_fk` memastikan hanya satu FK terisi.
2. `validatePackage()` mengecek tiap item pada tanggal sesuai hari ke-N paket:
   - Destinasi: kuota harian >= jumlah pax
   - Penginapan: kamar tersedia >= jumlah kamar
   - Armada: unit tersedia >= jumlah unit dan kapasitas total >= pax
3. Hasil berupa `valid` (true/false) beserta alasan per item.
4. Query PostGIS `ST_DWithin` memastikan penginapan berada dalam radius 20 km dari destinasi.

## Menjalankan
```
psql -d nusantarago -f schema_package_items.sql
psql -d nusantarago -f seed_data.sql
node package_validation.js
psql -d nusantarago -f escrow_ledger.sql
node payment_gateway.js
```

Catatan: `payment_gateway.js` berisi logika verifikasi dan pencatatan (tanpa memanggil API asli). Pemanggilan Snap/Invoice sungguhan memerlukan server key sandbox.
