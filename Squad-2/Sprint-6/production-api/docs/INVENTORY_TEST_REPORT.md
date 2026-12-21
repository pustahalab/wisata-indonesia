# Issue #27 · Laporan pengujian inventory

Pengujian 21 Desember 2026 dijalankan di Windows dengan Node.js 24.18.0, npm 11.16.0, TypeScript 5.9.3, pg 8.23.1 dan PostgreSQL 16.16 sementara di localhost.

| Pemeriksaan | Hasil aktual |
| --- | --- |
| `npm.cmd run typecheck` | Lulus tanpa diagnostik |
| `npm.cmd run build` | Lulus, hasil di dist |
| `node --test test/inventory-validation.test.js` | 15 unit test lulus |
| `npm.cmd test` dengan PostgreSQL | 22 lulus, 0 gagal, 0 dilewati. Termasuk 15 unit dan 7 integrasi |

## Cakupan

[Unit test](../test/inventory-validation.test.js) menggunakan client tiruan untuk memeriksa urutan kueri, parameter, ketiadaan kontrol transaksi, penerusan SQLSTATE, tiket aktif dan kategori hari, kekurangan kuota, kamar per malam, tanggal keluar eksklusif, sewa harian, skema kendaraan, sumber stok belum terverifikasi, input salah, UUID duplikat, periode tumpang tindih, kegagalan sebagian keranjang dan transaksi tidak aktif.

[Tes integrasi](../test/inventory-postgres.test.js) memakai dua koneksi pg nyata. Tiap tes memakai skema uji unik dengan subset kolom PostgreSQL Squad 3 dan ekstensi Issue #28. Data serta skema uji dihapus saat tes berakhir. Server sementara dihentikan setelah pengujian.

| Skenario PostgreSQL | Bukti yang diperiksa |
| --- | --- |
| Status dan masa berlaku | Hold unpaid aktif serta paid, confirmed dan completed mengurangi stok. Unpaid kedaluwarsa, cancelled dan refunded diabaikan. Autocommit ditolak. |
| Rollback pemanggil | Satu booking dan lima detail terlihat di transaksi pertama. Setelah rollback, koneksi kedua melihat nol booking dan nol detail, kemudian bisa mengambil seluruh stok. |
| Tanpa kolom Issue #28 | Layanan berkapasitas 12 penumpang tetap menghasilkan TRANSPORT_STOCK_UNAVAILABLE. |
| Tiket READ COMMITTED | Peminta kedua menunggu lalu menerima INSUFFICIENT_INVENTORY setelah commit pertama. |
| Tiket SERIALIZABLE | Transaksi kedua gagal dengan 40001. Transaksi baru melihat kuota habis. |
| Kamar READ COMMITTED | Periode yang beririsan satu malam gagal setelah pemegang lock commit. |
| Kendaraan READ COMMITTED | Sewa yang beririsan satu hari gagal setelah pemegang lock commit. |

Keempat uji konkurensi memeriksa `pg_blocking_pids` sebelum commit untuk membuktikan bahwa koneksi kedua menunggu koneksi pertama. Jumlah tersimpan setelah konflik sama dengan permintaan pertama. Hasil ini berlaku untuk protokol yang diuji. CheckoutService Edward, endpoint, Redis, skema produksi penuh dan jalur konfirmasi lama belum diuji bersama.

## Menjalankan ulang

Dari root repositori, gunakan PowerShell dengan database PostgreSQL khusus tes yang mengizinkan pembuatan skema. Isi `INVENTORY_TEST_DATABASE_URL` melalui konfigurasi lokal. Tes tidak menggunakan `DATABASE_URL`.

```powershell
Set-Location 'Squad-2/Sprint-6/production-api'
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
```

Tanpa `INVENTORY_TEST_DATABASE_URL`, tujuh tes PostgreSQL ditandai dilewati. Jalankan build ulang setelah perubahan TypeScript karena node:test membaca JavaScript dari dist.
