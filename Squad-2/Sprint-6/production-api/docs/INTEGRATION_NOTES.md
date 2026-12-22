# Issue #27 - Catatan integrasi inventory

## Target PostgreSQL

Gunakan skema UUID canonical untuk katalog, layanan, user, dan booking. Terapkan [migration stok harian](../migrations/001_transport_inventory_daily.up.sql) pada schema yang sama. Migration membuat `transport_inventory_daily` dengan primary key `(transport_id, service_date)`, foreign key `transport_services.id`, kapasitas fisik kotor `total_units`, dan status tanggal `is_active`. Tidak ada default positif atau seed stok.

| Produk | Sumber kapasitas | Perilaku |
| --- | --- | --- |
| Tiket | `destination_tickets.daily_quota` | Tiket aktif dan `day_type` harus sesuai tanggal. |
| Kamar | `accommodation_rooms.total_stock` | UUID room; check-in inklusif, check-out eksklusif, diperiksa per malam. |
| Kendaraan | `transport_inventory_daily.total_units` | Row aktif dan valid wajib ada untuk setiap tanggal sewa. |

Jangan memakai `capacity_passengers`, angka rekomendasi, angka mock, atau stok sisa sebagai kapasitas produksi. Data stok harian aktual harus tersedia sebelum transport dapat dipesan. Row hilang, nol, nonaktif, atau tidak valid ditolak. Proses operasional pengisian stok berada di luar package Sprint 6.

## Deployment dan data stok

1. Pastikan schema mempunyai `users.id`, `partners.user_id`, `transport_services.id`, `transport_services.partner_id`, dan relasi booking sesuai kontrak UUID.
2. Terapkan migration sekali melalui prosedur deployment yang disetujui. Sertakan file SQL dalam distribusi deployment database.
3. Berikan checkout akses baca dan row locking yang diperlukan. Batasi akses penulisan stok aktual sesuai proses operasional.
4. Sebelum migration down, hentikan penulis stok, rekonsiliasi reservasi aktif, dan cadangkan data. Migration down menghapus semua row stok.

```powershell
if (-not $env:INVENTORY_MIGRATION_URL) { throw 'Target migration belum diatur' }
psql --dbname "$env:INVENTORY_MIGRATION_URL" --set ON_ERROR_STOP=1 --single-transaction --file migrations/001_transport_inventory_daily.up.sql
```

## Inventory dan checkout

Checkout memakai satu `PoolClient` dan satu transaksi `SERIALIZABLE` untuk inventory validation serta penulisan booking. `InventoryValidationService` memakai client yang diberikan checkout; ia tidak membuka transaksi, commit, rollback, atau melepas koneksi. Ticket, room, transport master, lalu daily transport row dikunci dalam urutan deterministik. Booking paid, confirmed, completed, dan unpaid yang belum expired mengurangi stock; cancelled, refunded, dan unpaid expired diabaikan.

Checkout tetap bertanggung jawab atas idempotency, expiry, retry serialization/deadlock, ambiguous commit, rollback, dan release lifecycle. Package inventory tidak membuat pool atau operasi administrasi stok.

Host Sprint 4 belum menyediakan checkout endpoint/module atau principal terverifikasi. Endpoint checkout tetap terblokir sampai host menyediakan `req.user.id` dari autentikasi terverifikasi. Tidak ada autentikasi baru atau endpoint anonim.

## Verifikasi

Gunakan database disposable dan environment khusus: `INVENTORY_TEST_DATABASE_URL` untuk inventory dan `CHECKOUT_TEST_DATABASE_URL` untuk combined checkout. Kedua suite tidak memakai `DATABASE_URL` generik. Tanpa URL khusus, PostgreSQL tests diskip dan harus dilaporkan BLOCKED. Lihat [laporan test](INVENTORY_TEST_REPORT.md).
