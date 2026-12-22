# Sprint 7 Squad 1: Offline Map Caching

Epic Offline Map Navigation, 8 SP. Dikerjakan Anastasya Geovani Manurung dan Raden Roro Anindya Anggitoputri.

## Tujuan

Di daerah blank spot, wisatawan tetap perlu buka peta. Idenya: selagi masih ada internet, aplikasi mengunduh "paket peta" satu kabupaten/kota, lalu dipakai dari HP saat sinyal hilang.

Sisi server (folder ini) adalah API yang menyiapkan paket itu. Sisi aplikasi yang mengunduh dan menampilkannya ada di `apps/mobile`. API menghitung tile peta apa saja yang menutup wilayah dan perkiraan ukuran unduhannya, jadi pengguna tahu sebelum mengunduh.

## Endpoint

```
GET /api/v1/offline-maps/regions
GET /api/v1/offline-maps/regions/{regency_id}/manifest
GET /api/v1/offline-maps/regions/{regency_id}/destinations
```

| Endpoint | Isi | Parameter opsional |
| --- | --- | --- |
| `regions` | kabupaten/kota yang punya destinasi approved, beserta jumlah destinasi dan kotak wilayahnya | `limit` (1-200, default 50), `offset`, `province_id` |
| `manifest` | kotak wilayah, daftar tile per zoom, perkiraan ukuran, template URL tile, `version` | `zoom_min` (default 10), `zoom_max` (default 14), keduanya 0-18; `padding_km` (default 2, maks 50) |
| `destinations` | pin destinasi approved dalam GeoJSON, koordinat urutan [bujur, lintang] | - |

Manifest dan pin dikirim dengan `ETag`. Kalau klien mengirim `If-None-Match` dan datanya belum berubah, server membalas 304. `version` di manifest berubah kalau destinasi di wilayah itu berubah.

| Kode | Arti |
| --- | --- |
| 200 | berhasil |
| 304 | belum berubah |
| 400 | parameter atau id wilayah salah |
| 404 | rute atau wilayah tidak ada (termasuk wilayah yang destinasinya belum approved semua) |
| 405 | bukan GET |
| 422 | wilayah terlalu besar, lebih dari `MAX_TILES` (default 20000 tile) |
| 500 | error server, tanpa detail ke klien |

Contoh respons ada di `docs/`.

## Pembagian

| Bagian | Pemegang | Isi |
| --- | --- | --- |
| Dasar | Anastasya | kerangka proyek, hitung tile, validasi parameter, query wilayah, indeks dan data demo, dokumentasi API |
| Endpoint | Roro | pembuat manifest dan pin, handler dan server, test API dan integrasi, pengecekan database, panduan Git |

Bagian Roro masuk lewat PR terpisah setelah PR Anastasya digabung, karena memakai file-file Anastasya. Detail masing-masing ada di `README-anastasya.md` dan `README-roro.md`.

## Cara menjalankan

Butuh Node.js 20.6 ke atas dan PostgreSQL yang sudah berisi skema Sprint 1.

```
psql -d <database> -f sql/01_index_offline.sql
psql -d <database> -f sql/02_seed_offline_demo.sql
npm install
npm test
npm start
```

Salin `.env.example` ke `.env` dan isi `DATABASE_URL`. Server jalan di port 3300, contoh: `http://localhost:3300/api/v1/offline-maps/regions`. Kedua file SQL aman dijalankan ulang.

`TILE_URL_TEMPLATE` di `.env.example` masih contoh. Server tile publik OpenStreetMap melarang unduhan massal, jadi harus diganti dengan server tile proyek (misalnya Mapbox di blueprint).

## Pengujian

Tanpa database, `npm test` menjalankan 55 test dan melewati 7 test integrasi. Dengan `DATABASE_URL`, 62 test. Yang dicek antara lain:

- nomor tile cocok dengan hitungan terpisah pakai rumus lain, termasuk titik di tepi dunia
- destinasi pending tidak ikut, ETag dan 304 jalan, 422 muncul tepat di atas batas
- id wilayah berisi teks aneh atau SQL injection ditolak 400 sebelum menyentuh database
- query memakai indeks `idx_destinations_regency_approved` (lihat `sql/03_cek_offline.sql`)

Dengan data demo, Kab. Manggarai Barat memberi 4 pin dan 311 tile (sekitar 5,9 MB) untuk zoom 10-14, padding 2 km. Kab. Sumba Barat Daya memberi 11 tile.

## Batasan yang diketahui

- Folder ini hanya sisi server. Layar unduh, penyimpanan lokal, dan peta offline ada di `apps/mobile` (lihat bagian "Peta offline" di `apps/mobile/README.md`).
- Ukuran unduhan hanya perkiraan: jumlah tile × `TILE_AVG_BYTES` (default 20000 byte).
- Kotak wilayah dianggap tidak melewati garis bujur 180, aman untuk Indonesia.
- Wilayah dihitung per kabupaten/kota dari titik destinasi approved.
- Koordinat di data demo perkiraan, bukan hasil survei.
- Belum dites di database tim dengan PostGIS asli. Query hanya memakai kolom `latitude` dan `longitude`, tanpa fungsi PostGIS.
- Issue #31 tidak memuat kriteria penerimaan rinci. Awalnya kami mengerjakan sisi server saja. Setelah revisi Sprint 7, sisi aplikasi (tombol "Unduh peta Kab. X", penyimpanan di HP, dan peta tanpa sinyal) dikerjakan di `apps/mobile`.
