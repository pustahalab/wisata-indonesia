# Issue #27 · Catatan integrasi inventory

## Target PostgreSQL

Gunakan [skema UUID Squad 3 Sprint 1](../../../../Squad-3/Sprint%201/SQL/nusantarago_sprint1.sql) untuk katalog, pemilik layanan dan booking. Tambahkan [tabel stok harian Squad 2](../migrations/001_transport_inventory_daily.up.sql) di schema PostgreSQL yang sama. Tidak ada perubahan pada SQL squad lain.

| Produk | Kapasitas kotor | Batas |
| --- | --- | --- |
| Tiket | `destination_tickets.daily_quota` per tiket dan hari | Tiket wajib aktif. Sabtu dan Minggu memakai weekend. Kalender hari libur khusus belum tersedia. |
| Kamar | `accommodation_rooms.total_stock` per tipe kamar per malam | Wajib mempunyai induk `accommodations.id`. Tidak ada status aktif atau kalender maintenance kamar pada skema dasar. Hanya stok nol dan pemakaian yang dapat menutup ketersediaan. |
| Kendaraan | `transport_inventory_daily.total_units` per layanan per tanggal | Wajib ada baris aktif untuk setiap hari sewa. Tidak ada nilai bawaan atau seed inventaris. |

UUID kamar dan layanan tidak boleh dicampur dengan ID dari [Squad 4 Sprint 1](../../../../Squad%204/Sprint%201/akomodasi%20%26%20transportasi.sql) atau `fleet_id` integer pada [kalender paket Squad 4](../../../../Squad%204/Sprint-4/schema_package_items.sql). Jangan memetakan `without_driver` menjadi `self_drive` tanpa kesepakatan resmi.

## Deployment dan pengembalian migration

1. Pastikan schema sasaran mempunyai `users.id`, `partners.user_id`, `transport_services.id`, `transport_services.partner_id` dan relasi booking sesuai kontrak UUID. Gunakan search_path yang tepercaya dan sama untuk migration, pool pengelolaan dan checkout.
2. Dari direktori package, jalankan migration up satu kali lewat prosedur deployment yang disetujui. Berkas SQL tersedia di repositori, sedangkan tarball npm saat ini hanya memuat hasil build. Sertakan berkas migration dalam distribusi deployment database.
3. Beri akses baca, penguncian dan penulisan yang diperlukan kepada peran backend. Batasi akses langsung mitra ke tabel. Jangan memberikan operasi DELETE kepada antarmuka pengelolaan stok.
4. Muat angka fisik per tanggal melalui `TransportInventoryStockService` menggunakan identitas mitra dari host. Sebelum baris itu ada, checkout transport gagal dengan 503. Tiket dan kamar tidak memerlukan query tabel transport.
5. Untuk rollback deployment, hentikan writer, rekonsiliasi reservasi aktif dan cadangkan data. [Migration down](../migrations/001_transport_inventory_daily.down.sql) menghapus tabel dan seluruh catatan stok tanpa CASCADE. Jangan menjalankannya selama stok masih digunakan. Up ulang menghasilkan tabel kosong.

Contoh menjalankan up dari PowerShell setelah menentukan koneksi migration tujuan secara eksplisit.

```powershell
if (-not $env:INVENTORY_MIGRATION_URL) { throw 'Target migration belum diatur' }
psql --dbname "$env:INVENTORY_MIGRATION_URL" --set ON_ERROR_STOP=1 --single-transaction --file migrations/001_transport_inventory_daily.up.sql
```

## Stok kendaraan

| Kolom | Makna |
| --- | --- |
| `transport_id`, `service_date` | Primary key gabungan, satu catatan per layanan UUID dan tanggal kalender |
| `total_units` | Integer wajib nonnegatif tanpa default. Jumlah fisik yang dapat dialokasikan sebelum dikurangi booking aktif. |
| `is_active` | Boolean wajib. False menutup tanggal. Nol dengan status aktif menghasilkan stok habis. |
| `updated_by_user_id`, `updated_at` | User dan waktu perubahan terakhir menurut PostgreSQL. Riwayat lengkap perubahan belum tersedia. |

Foreign key layanan dan user menggunakan `ON DELETE RESTRICT` agar penghapusan induk tidak diam-diam menghilangkan catatan. Pengelola harus merekonsiliasi referensi sebelum menghapus induk.

- Squad 2 memelihara struktur dan perhitungan. Pemilik layanan bertanggung jawab memperbarui alokasi fisik setelah memperhitungkan maintenance. Jangan mengisi angka sisa setelah penjualan. [Data rekomendasi #28](../../../../Squad-3/Sprint%206/sql/rekomendasi_paket_kustom.sql), `available_units`, kapasitas penumpang dan tarif tidak dipakai sebagai stok.
- Hanya sewa per hari didukung. Skema permintaan harus sama dengan `transport_services.rental_scheme`. Pada skema dasar, tarif harian numerik nonnegatif menunjukkan satuan harian bagi `with_driver` dan `self_drive`. Jika terdapat kolom `price_unit`, nilainya harus eksplisit `per_day`. NULL, per jam dan per perjalanan ditolak. Untuk `per_route`, tarif saja tidak cukup dan diperlukan satuan harian eksplisit. Status layanan nonaktif bila tersedia juga menutup penjualan.
- Kapasitas dihitung per layanan, tanpa identitas per kendaraan. Bila satu unit fisik dipakai oleh beberapa layanan, mitra harus memisahkan alokasi fisik agar tidak terjadi penjualan ganda. Belum ada dukungan slot jam atau kendaraan lintas katalog.
- Host mengautentikasi pengguna. Service mengecek `users.id → partners.user_id → transport_services.partner_id` melalui JOIN, mengunci master dengan `FOR UPDATE` dan relasi partner dengan `FOR SHARE`. Kepemilikan yang tidak cocok menghasilkan 403. Kebijakan autentikasi dan persetujuan akun tetap milik host.
- Service mengelola transaksi `READ COMMITTED` tersendiri dan mengambil lock tanggal setelah lock master. Master juga mengoordinasikan pembuatan baris yang belum ada. Setelah membaca pemakaian, service menolak kapasitas di bawah pemakaian serta penonaktifan tanggal dengan booking aktif. Perubahan sah di-upsert dan di-commit. Kegagalan memicu rollback. Koneksi dibuang jika rollback gagal.

## Checkout dan penulis lain

Lihat [kontrak penggunaan modul](INVENTORY_CONTRACT.md). Pada checkout `9b59764`, [CheckoutModule.register](../../multi-partner-checkout/src/checkout/checkout.module.ts) mendukung `imports` dan alias `INVENTORY_VALIDATION`. [CheckoutService](../../multi-partner-checkout/src/checkout/checkout.service.ts) mengirim DTO snake_case, memeriksa `validated_and_locked`, dan menyimpan satu detail per tanggal melalui transaksi yang sama. Hindari mengimpor duplikat kelas NestJS dari dua instalasi.

- Urutan checkout adalah tiket, kamar, master transport dan kemudian tanggal transport. Gunakan urutan UUID dan tanggal menaik. Setelah lock tiap jenis diperoleh, SELECT terpisah memasangkan array UUID dengan tanggal menurut indeks melalui `unnest`. Setiap UUID diulang untuk masing-masing tanggal. Hasil `SUM(quantity)::text` wajib integer desimal valid. Tidak ada baris pemakaian berarti nol.
- Kurangi booking `paid`, `confirmed`, `completed` dan `unpaid` dengan `expires_at > statement_timestamp()`. Abaikan `cancelled`, `refunded` serta hold kedaluwarsa. Status Redis saja tidak menentukan pemakaian di PostgreSQL.
- Semua jalur pemesanan, termasuk [reservasi Sprint 4](../../../Sprint-4/production-api/src/reservations/reservations.service.ts) dan webhook, perlu menggunakan protokol lock serta aturan status yang sama. Sprint 4 masih menghitung paid dan confirmed saja. Rekonsiliasi data historis yang hanya menyimpan tanggal awal atau angka stok bersih sebelum digunakan. Jangan mengaktifkan kembali hold kedaluwarsa tanpa memvalidasi ketersediaan.
- Checkout tetap bertanggung jawab atas idempotensi, TTL Redis, validitas hold setelah menunggu lock, transaksi booking, penanganan hasil commit ambigu, harga dan pembayaran. Pengelolaan stok memakai pool terpisah secara logis melalui token host yang sama. Jangan menjalankan perubahan stok dari dalam transaksi checkout.
- Uji lintas package memakai adapter lock tiruan. Integrasi Redis dan autentikasi host produksi, konfigurasi database deployment serta pasokan stok mitra aktual belum diverifikasi.

## Verifikasi

Jalankan `npm ci`, `npm run typecheck`, `npm run build` dan `npm run test:unit`. Gunakan `INVENTORY_TEST_DATABASE_URL` khusus database disposable untuk `npm run test:integration` dan `npm test`. Lihat [laporan pengujian](INVENTORY_TEST_REPORT.md).
