# Issue #27 - Laporan pengujian inventory dan checkout

Verifikasi dijalankan pada branch `cllacrcs-patch-1` dengan working tree lokal. Pengelolaan stok transport mitra telah dihapus; fixture PostgreSQL memasukkan daily stock secara eksplisit untuk menguji validasi. Migration tidak menambahkan stok produksi.

## Hasil terkini

| Package | Perintah | Hasil |
| --- | --- | --- |
| Inventory | `npm.cmd ci` | Berhasil; 40 package terpasang, 0 vulnerability |
| Inventory | `npm.cmd run typecheck` | Lulus |
| Inventory | `npm.cmd run build` | Lulus |
| Inventory | `npm.cmd run test:unit` | 31 lulus, 0 gagal |
| Inventory | `npm.cmd run test:integration` | BLOCKED: 15 tes diskip karena `INVENTORY_TEST_DATABASE_URL` tidak diatur |
| Inventory | `npm.cmd test` | 31 lulus, 0 gagal, 15 diskip |
| Checkout | `npm.cmd ci` | Berhasil; 45 package terpasang, 0 vulnerability |
| Checkout | `npm.cmd run typecheck` | Lulus |
| Checkout | `npm.cmd run build` | Lulus |
| Checkout | `npm.cmd test` | 20 lulus, 0 gagal |
| Checkout | `npm.cmd run test:integration` | BLOCKED: 8 tes diskip karena `CHECKOUT_TEST_DATABASE_URL` tidak diatur |

Build dan typecheck berhasil. PostgreSQL integration tests belum membuktikan locking atau atomicity pada database karena kedua URL khusus tes tidak tersedia. Jangan menganggap tes yang diskip sebagai keberhasilan integrasi.

## Cakupan yang dipertahankan

Unit inventory menguji validasi snake_case, normalisasi dan agregasi, kuota tiket, stok kamar per malam, transport per tanggal, rental scheme, lock, dan kepemilikan transaction boundary oleh caller.

Inventory PostgreSQL test mempertahankan validasi transaksi caller, status dan expiry booking, rentang per tanggal, overlap, migration harian, stok hilang/nol/nonaktif, rollback, dan konkurensi ticket/accommodation/transport. Test fixture mengisi row transport secara eksplisit lewat query SQL dalam schema uji terisolasi.

Checkout unit tests menguji transaksi SERIALIZABLE, idempotency, retry serialization/deadlock, expiry, rollback, ambiguous commit, dan release lifecycle. Combined checkout PostgreSQL suite tetap menggunakan CheckoutService, InventoryValidationService serta tiga repository PostgreSQL asli, tetapi belum dapat dijalankan tanpa `CHECKOUT_TEST_DATABASE_URL`.

## Host integration

Squad 4 Sprint 4 belum menyediakan checkout endpoint/module atau principal terverifikasi di aplikasi host. Endpoint checkout tetap diblokir sampai integrasi host memberikan `req.user.id` hasil autentikasi. Tidak ada sistem autentikasi baru yang dibuat untuk Issue #27.

## Menjalankan PostgreSQL integration tests

Gunakan database disposable yang mengizinkan pembuatan schema. Kedua suite hanya membaca environment khususnya masing-masing dan tidak menggunakan `DATABASE_URL` generik.

```powershell
$env:INVENTORY_TEST_DATABASE_URL = 'postgres://.../disposable_test_db'
$env:CHECKOUT_TEST_DATABASE_URL = 'postgres://.../disposable_test_db'
```

Jalankan `npm.cmd run test:integration` pada masing-masing package. Jika URL belum diatur, hasil `node:test` akan berupa skip dan statusnya BLOCKED.
