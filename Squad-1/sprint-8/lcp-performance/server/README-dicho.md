# Audit Performa Server (Sprint 8, #36)

Bagian server dari #36. Bagian aplikasi Flutter ada di `../LAPORAN-AUDIT.md` (Oda, PR #126).

## Tujuan
Cek apakah API yang dipakai aplikasi tetap cepat kalau datanya banyak (skala 38 provinsi), dan cari tahu kenapa request pertama lebih lambat (temuan di laporan Oda: request pertama 537-664 ms, request berikutnya 23-66 ms).

## Endpoint yang diukur
| Port | Endpoint | Folder |
|---|---|---|
| 3000 | nearby | `sprint-2/geospasial` |
| 3100 | pencarian | `sprint-4/integrasi` |
| 3200 | proximity | `sprint-5/proximity` |

## Isi folder
- `sql/00_tabel_paket_uji.sql`: tabel paket untuk database uji (DDL Squad 3 bentrok dengan tabel Squad 4, jadi dibuat versi kecilnya)
- `sql/01_seed_data_besar.sql`: data palsu 5000 destinasi di 38 provinsi, 2500 penginapan, 1250 transportasi, 500 paket
- `sql/02_explain.sql`: EXPLAIN query ketiga server (dibuat oleh `scripts/buat-explain.js`)
- `scripts/ukur-api.js`: skrip ukur waktu respons
- `hasil/`: hasil pengukuran

## Metode
- Database uji terpisah (`uji36`) di Docker, PostgreSQL 16 + PostGIS 3.4, laptop yang sama dengan server
- Dingin: request pertama setelah server dinyalakan, 5 kali (server dimatikan dan dinyalakan lagi tiap kali)
- Hangat: 20 request saat server sudah jalan, setelah 3 request pemanasan
- Diukur dua kali: data demo, lalu data besar

## Cara menjalankan
Dari folder repo:

```powershell
docker start nusantarago-db
docker exec nusantarago-db psql -U nusantara -d nusantarago -c "CREATE DATABASE uji36;"

$files = @(
  "Squad-1/sprint-1/schema.sql",
  "Squad 4/Sprint 1/akomodasi & transportasi.sql",
  "Squad-1/sprint-8/lcp-performance/server/sql/00_tabel_paket_uji.sql",
  "Squad-1/sprint-4/integrasi/sql/01_destination_rekomendasi.sql",
  "Squad-1/sprint-5/proximity/sql/01_index_penginapan.sql",
  "Squad-1/sprint-5/proximity/sql/02_index_transport.sql",
  "Squad-1/sprint-2/geospasial/sql/seed_sample.sql",
  "Squad-1/sprint-4/integrasi/sql/02_seed_demo.sql",
  "Squad-1/sprint-5/proximity/sql/03_seed_penginapan_demo.sql",
  "Squad-1/sprint-5/proximity/sql/04_seed_transport_demo.sql"
)
foreach ($f in $files) {
  docker cp "$f" nusantarago-db:/tmp/langkah.sql
  docker exec nusantarago-db psql -U nusantara -d uji36 -q -f /tmp/langkah.sql
}

foreach ($d in "Squad-1/sprint-2/geospasial", "Squad-1/sprint-4/integrasi", "Squad-1/sprint-5/proximity") {
  Push-Location $d; npm install; Pop-Location
}

$U = "Squad-1/sprint-8/lcp-performance/server"
$DB = "postgresql://nusantara:nusantara_dev@localhost:5432/uji36"
node "$U/scripts/ukur-api.js" --db $DB --label demo-sebelum

docker cp "$U/sql/01_seed_data_besar.sql" nusantarago-db:/tmp/besar.sql
docker exec nusantarago-db psql -U nusantara -d uji36 -f /tmp/besar.sql
node "$U/scripts/ukur-api.js" --db $DB --label besar-sebelum

docker cp "$U/sql/02_explain.sql" nusantarago-db:/tmp/explain.sql
docker exec nusantarago-db psql -U nusantara -d uji36 -f /tmp/explain.sql | Out-File -Encoding utf8 "$U/hasil/explain-besar-sebelum.txt"
```

Error `role "postgres" does not exist`, `\restrict`, dan `transaction_timeout` waktu menjalankan `schema.sql` bisa diabaikan.

## Hasil

### Waktu respons (ms)
Data demo: 17 destinasi. Data besar: 5.017 destinasi di 38 provinsi.

| Endpoint | Dingin demo | Dingin besar | Hangat demo | Hangat besar | Naik (hangat) |
|---|---|---|---|---|---|
| nearby Tugu 5 km | 47,5 | 49,5 | 1,7 | 2,8 | 1,6x |
| pencarian tanpa kata kunci | 35,7 | 57,3 | 2,3 | 24,8 | 10,8x |
| pencarian q=pantai | 36,7 | 41,3 | 2,2 | 7,7 | 3,5x |
| proximity Tugu 5 km | 58,9 | 59,1 | 2,4 | 4,3 | 1,8x |

Detail tiap ukur ada di `hasil/demo-sebelum.md` dan `hasil/besar-sebelum.md`.

### Temuan
1. Semua endpoint jauh di bawah target 2 detik, termasuk di data besar. Paling lama 60 ms.
2. nearby dan proximity hampir tidak terpengaruh jumlah data. EXPLAIN menunjukkan keduanya memakai indeks GIST (`idx_destinations_geography_gist`, `idx_accommodations_geog_gist`, `idx_transport_services_geog_gist`), waktu eksekusi di bawah 10 ms.
3. Request pertama (dingin) sekitar 35-60 ms, request berikutnya 2-25 ms. Selisihnya waktu membuka koneksi ke database, dan tidak bergantung pada jumlah data. Angka ini jauh lebih kecil dari temuan di laporan aplikasi (537-664 ms), jadi sebagian besar waktu request pertama di aplikasi kemungkinan berasal dari sisi aplikasi/emulator, bukan dari server.
4. Pencarian tanpa kata kunci satu-satunya yang naik cukup besar (10,8x). Di `hasil/explain-besar-sebelum.txt` terlihat daftar paket disusun untuk setiap destinasi approved (`loops=3999`) sebelum diambil 20 teratas, dan bagian ini memakai 13.857 dari 14.027 buffer.
5. Respons terbesar 8,3 KB, belum ada yang memakai gzip.

### Optimasi
Tidak ada perubahan kode. Semua endpoint sudah di bawah target, dan menjelang UAT kode Sprint 2, 4, dan 5 yang dipakai aplikasi tidak diubah.

Rekomendasi:
- **Pencarian:** susun daftar paket hanya untuk destinasi di halaman yang diminta (urutkan dan ambil 20 dulu, baru susun paketnya). Hasil API tidak berubah karena yang diubah hanya urutan prosesnya. Belum dimasukkan karena query ini milik Sprint 4 (#16) dan sebaiknya dikerjakan bersama Roro setelah UAT.
- **Gzip dan Cache-Control/ETag:** belum perlu selama respons masih di bawah 10 KB.
- **Request pertama:** bisa dikurangi dengan membuka koneksi database saat server dinyalakan, tapi selisihnya hanya sekitar 40 ms.

## Batasan
- Server dan database di laptop yang sama, tidak ada latensi jaringan
- Data besar adalah data palsu, bukan data lapangan
