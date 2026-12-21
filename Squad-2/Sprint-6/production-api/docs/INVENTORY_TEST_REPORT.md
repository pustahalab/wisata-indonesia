# Issue #27 · Laporan pengujian inventory

Pengujian pada branch `cllacrcs-patch-1` dengan perubahan Sprint 6 yang belum di-commit di atas `e8d033a`. Lingkungan Windows, Node.js 24.18.0, npm 11.16.0, TypeScript 5.9.3, NestJS 11.2.14, pg dan @types/pg 8.23.1, serta PostgreSQL 16.16 lokal sementara.

| Perintah | Hasil aktual |
| --- | --- |
| `npm.cmd ci` | 40 package terpasang |
| `npm.cmd run typecheck` | Lulus tanpa diagnostik |
| `npm.cmd run build` | Lulus. JS dan deklarasi TypeScript terverifikasi untuk index, InventoryModule dan TransportInventoryStockService |
| `npm.cmd run test:unit` | 36 lulus, 0 gagal, 0 dilewati |
| `npm.cmd run test:integration` | 18 lulus, 0 gagal, 0 dilewati |
| `npm.cmd test` | **54 lulus, 0 gagal, 0 dilewati** |
| Checkout `npm.cmd ci` | 45 package terpasang dari lockfile checkout |
| Checkout `npm.cmd run typecheck` | Lulus tanpa diagnostik |
| Checkout `npm.cmd run build` | Lulus |
| Checkout `npm.cmd test` | **20 lulus, 0 gagal, 0 dilewati** |
| Checkout `npm.cmd run test:integration` | **8 lulus, 0 gagal, 0 dilewati** |

Total gabungan mencakup kedua kelompok tes. Pemeriksaan tambahan lintas package di bawah dilaporkan terpisah.

## Unit dan modul

- [Validasi](../test/inventory-validation.test.js) menguji UUID, batas integer, agregasi duplikat dan periode beririsan, hari kunjungan, tahun kabisat, periode eksklusif, data rusak, kekurangan kuota, stok kamar, kapasitas per tanggal, urutan lock, isolasi transaksi dan error.
- [Modul dan pengelolaan](../test/inventory-module.test.js) menguji ekspor lima provider, pool host, penolakan input, kepemilikan, batas penurunan stok, transaksi pengelolaan dan koneksi yang harus dibuang saat rollback gagal. Tes unit menggunakan client tiruan.

## PostgreSQL

[Tes integrasi](../test/inventory-postgres.test.js) menggunakan skema UUID terisolasi yang mencakup kolom relevan dari katalog, users, partners, bookings dan booking_items. Koneksi checkout dan pengelolaan memakai search_path skema uji unik yang sama. Migration stok harian asli dijalankan pada skema uji. Setiap stok kendaraan positif dibuat eksplisit lewat `setDailyStock`. Skema uji dihapus setelah tes dan server sementara telah dihentikan.

| Skenario | Bukti yang diperiksa |
| --- | --- |
| Transaksi caller | Autocommit, transaksi gagal dan REPEATABLE READ ditolak. Caller tetap menguasai rollback. |
| Identitas dan periode | Tiket dan kamar dengan UUID sama tidak saling mengurangi. Tanggal berbeda dipisahkan. ID properti ditolak sebagai ID kamar. |
| Kuota | Tiket nonaktif, kuota nol dan kamar habis malam kedua ditolak. Hari keluar dan hari akhir sewa tidak dihitung. |
| Status | Paid, confirmed, completed serta unpaid aktif mengurangi stok. Cancelled, refunded dan unpaid kedaluwarsa diabaikan. |
| Overlap | Dua periode kamar yang beririsan digabung per malam. Pemakaian dikurangi sekali dari kapasitas kotor. |
| Migration dan sumber | Down lalu up menghasilkan tabel kosong. Tabel hilang atau tanggal kedua hilang ditolak walau ada kapasitas penumpang dan angka rekomendasi. |
| Kendaraan | Satuan yang tidak sesuai, tanggal nonaktif, nol, kapasitas berbeda antarhari, stok tidak cukup dan pemakaian aktif pada satu tanggal diperiksa. |
| Pengelolaan | Mitra lain tidak dapat membuat atau mengubah stok. Identitas dan waktu tersimpan. Tidak dapat menurunkan kapasitas di bawah pemakaian atau menutup layanan yang sedang dipakai. Foreign key melindungi master. |
| Rollback gabungan | Satu booking dan lima detail dibatalkan oleh caller. Koneksi lain melihat nol baris dan bisa memvalidasi ulang. |
| Konkurensi | Pada READ COMMITTED transaksi kedua ditolak ketika berebut tiket, kamar atau kendaraan. Pada SERIALIZABLE konflik tiket menghasilkan 40001 dan transaksi baru melihat stok habis. |
| Checkout vs perubahan stok | Perubahan kapasitas menunggu transaksi checkout, membaca booking yang baru di-commit, lalu ditolak karena kapasitas baru terlalu rendah. |

Kelima tes konkurensi memeriksa `pg_blocking_pids` sebelum commit. Jaminan ini bergantung pada penulis lain yang mengikuti protokol penguncian dan penulisan harian yang sama.

## Pemeriksaan lintas package

Combined suite di [checkout.integration.test.js](../../multi-partner-checkout/test/checkout.integration.test.js) membangun package inventory lalu menggunakan CheckoutService, InventoryValidationService dan tiga repository PostgreSQL asli. Setiap kasus membuat schema sementara bernama acak, menerapkan migration checkout dan stok kendaraan, lalu menjatuhkan schema tersebut.

Combined suite membuktikan mixed ticket/room/transport checkout dan lima baris harian, replay idempotent serta konflik payload, rollback untuk stok hilang dan kegagalan insert setelah sebagian detail, expiry sebelum commit, concurrent ticket checkout tanpa overselling, penggunaan unpaid aktif, ignored cancelled/expired usage, dan release gagal yang dapat diulang hingga status booking cancelled. Adapter lock eksternal memakai fake, jadi Redis nyata, HTTP Squad 5, autentikasi host, payment gateway dan stok fisik mitra tidak diuji.

## Menjalankan ulang

Dari root repositori, gunakan URL PostgreSQL disposable yang mengizinkan pembuatan skema. Konfigurasikan `INVENTORY_TEST_DATABASE_URL` melalui lingkungan lokal. Tes tidak menggunakan `DATABASE_URL` generik.

```powershell
Set-Location 'Squad-2/Sprint-6/production-api'
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:unit
if (-not $env:INVENTORY_TEST_DATABASE_URL) { throw 'URL PostgreSQL khusus tes belum diatur' }
npm.cmd run test:integration
npm.cmd test
```

Jika dijalankan langsung tanpa URL khusus, node:test menandai 18 tes PostgreSQL sebagai dilewati. Setiap script tes menjalankan build sebelum memuat JavaScript dari dist.
