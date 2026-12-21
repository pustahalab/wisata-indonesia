# Issue #27 · Hasil audit dan keputusan integrasi

## Sumber data

Target implementasi adalah kontrak PostgreSQL UUID di dokumen arsitektur NusantaraGo dan `Squad-3/Sprint 1/SQL/nusantarago_sprint1.sql`. Keduanya cocok dengan akses tabel booking di `Squad-2/Sprint-4/production-api/src/reservations/reservations.service.ts`. Skema deployment belum diverifikasi. Tidak ada migrasi yang diterapkan.

| Sumber di repositori | Temuan dan konsekuensi |
| --- | --- |
| Squad 2 Sprint 1 | MySQL, CHAR(36), ENUM dan InnoDB. Referensi logika kuota saja. |
| Squad 2 Sprint 2 dan 3 | Mesin aturan KYC Python dan frontend admin/mitra dengan mock. Tidak menyediakan transaksi checkout. |
| Squad 2 Sprint 4 | NestJS, TypeScript strict, pg dan node:test. Pola penguncian tiket berurutan serta agregasi terpisah dapat dipakai. `confirmBookingTickets` membuka transaksi dan menulis tiket paket sendiri sehingga tidak boleh dipanggil dari inventory. |
| Squad 2 Sprint 5 | Migrasi payout bergantung pada `public.booking_items`. Tidak menambah rentang tanggal. Pertahankan referensi booking dan item untuk settlement. |
| Squad 4 Sprint 1 | `accommodation_id`, `room_id`, `total_rooms`, `available_rooms`, `transport_id`, `without_driver` dan `price_unit` berbeda dari target. Kapasitas adalah penumpang. Angka kamar tersedia tidak mempunyai tanggal. |
| Squad 4 Sprint 4 | `lodging_availability` dan `fleet_availability` memakai ID integer. Booking paket memakai `pending_payment`. Belum ada pemetaan ke ID UUID, tipe kamar dan booking target. |
| Squad 3 Sprint 6, `sql/rekomendasi_paket_kustom.sql` | Issue #28 menambahkan `available_units` dan `is_active` ke `transport_services`. Default 4 berasal dari fitur rekomendasi. Nilai tersebut belum membuktikan ukuran armada nyata. |
| Blueprint dan dokumen arsitektur | Kalender `room_availability_calendar` disebut di blueprint, tidak ada DDL terkait di skema target. `booking_items` hanya mempunyai `visit_date`. |

## Perhitungan dan batas penguncian

1. Validasi semua input, lalu gabungkan berdasarkan jenis, UUID dan tanggal penggunaan. Akhir periode tidak ikut dihitung.
2. Kunci berturut-turut `destination_tickets.id`, `accommodation_rooms.id` dan `transport_services.id` memakai `ORDER BY id FOR UPDATE`. Kamar harus mempunyai induk `accommodations.id` sesuai `accommodation_id`. Setiap UUID dikunci sekali per jenis. Baris master juga membuat permintaan tanggal berbeda pada UUID yang sama saling menunggu.
3. Setelah penguncian tiap jenis, baca pemakaian dalam pernyataan terpisah. `unnest` memasangkan UUID dan tanggal berdasarkan posisi. Gunakan UUID berulang untuk hari berbeda. Validasi hasil `SUM(bi.quantity)::text` sebagai bilangan bulat nonnegatif yang presisi. Baris pemakaian yang tidak ditemukan berarti nol. Nilai agregat rusak menyebabkan penolakan. Ketersediaan harian adalah kapasitas kotor dikurangi jumlah yang berlaku, dengan batas bawah nol. Kapasitas tamu dan penumpang tidak ikut dihitung.
4. Hitung `paid`, `confirmed`, `completed`, dan `unpaid` dengan `expires_at > statement_timestamp()`. Waktu diperiksa setelah menunggu lock. Abaikan `cancelled`, `refunded` dan `unpaid` kedaluwarsa. Enum target tidak memiliki status `expired`.
5. Jika satu tanggal gagal, hentikan validasi. Kunci tetap dipegang transaksi induk hingga pemanggil menyelesaikannya. Lihat [kontrak Edward](INVENTORY_CONTRACT.md).

## Stok kendaraan

**Keputusan audit ini adalah mempertahankan blokir transport secara default.** Angka di repositori belum menunjukkan jumlah fisik yang dapat dijual sebelum reservasi.

- [SQL rekomendasi #28](../../../../Squad-3/Sprint%206/sql/rekomendasi_paket_kustom.sql) memasang default 4 pada baris lama, mengisi Toyota Hardtop dengan 5 dan menambahkan contoh kendaraan dengan angka tetap. [Server rekomendasi](../../../../Squad-3/Sprint%206/web-app/server.js) menyimpan perubahan dalam `data/store.json`. Perubahan di portal tersebut tidak membuktikan sinkronisasi stok PostgreSQL.
- [Squad 4 Sprint 1](../../../../Squad%204/Sprint%201/akomodasi%20%26%20transportasi.sql) mendefinisikan `price_unit` terpisah dari `rental_scheme`. Contoh bus memakai `with_driver` sekaligus `per_trip`. Kapasitas penumpang tidak menyatakan jumlah unit. [Squad 4 Sprint 4](../../../../Squad%204/Sprint-4/schema_package_items.sql) menyediakan kalender armada, namun `fleet_id` integer tidak mempunyai relasi ke UUID layanan. Jangan menjumlahkan atau mengurangi kedua sumber itu bersama-sama.
- Pada katalog UUID Squad 3, repository membaca baris yang dikunci. Jika kolom `price_unit` ada, hanya `per_day` diterima. NULL, `per_hour`, `per_trip` atau nilai asing tetap ditolak walau ada tarif harian. Jika kolom tidak ada, skema Squad 3 memakai `price_per_day` numerik nonnegatif untuk `with_driver` atau `self_drive`. `per_route` memerlukan satuan harian eksplisit. `rental_scheme` wajib sama dengan data server. Belum ada alokasi slot jam atau perjalanan.
- Sebelum mengaktifkan `VERIFIED_DAILY_TRANSPORT_STOCK`, Squad 3 dan 4 harus memastikan **seluruh** layanan yang terjangkau mempunyai sumber unit fisik yang diaudit, status aktif yang valid dan kapasitas harian tetap sebelum booking. Pastikan unit yang sama tidak dijual dua kali di layanan berbeda. Bila ketersediaan berubah per hari atau angka sudah dikurangi booking, biarkan token nonaktif. Nilai kosong, negatif, pecahan atau tipe salah ditolak dengan `TRANSPORT_STOCK_UNAVAILABLE`. Nol yang valid berarti habis.

## Integrasi checkout dan pembagian tanggung jawab

Pemeriksaan memakai branch dari `1170102` dengan checkout `9f88bbf`. Gunakan [kontrak inventory](INVENTORY_CONTRACT.md) dan tipe dari [inventory.types.ts](../src/inventory/inventory.types.ts). Pemasangan tarball serta injeksi melalui `CheckoutModule.register()` sudah diuji pada salinan host. Pembuatan checkout sukses dengan dua service asli masih menunggu penyesuaian berikut.

| Lokasi | Kondisi dan tindakan pemilik checkout |
| --- | --- |
| [CheckoutModule](../../multi-partner-checkout/src/checkout/checkout.module.ts) | Masukkan `InventoryModule` di `imports` bersama modul pool dan gunakan `{ provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService }`. Pastikan satu runtime NestJS dan pg 8.23.1 dengan tipe yang sesuai. Hindari symlink yang menggunakan node_modules pengembangan inventory. |
| [Port](../../multi-partner-checkout/src/contracts/checkout.types.ts) dan [DTO](../../multi-partner-checkout/src/checkout/checkout.dto.ts) | Port dan [dokumen checkout](../../multi-partner-checkout/INVENTORY_VALIDATION_CONTRACT.md) masih memakai `CheckoutItem[]` dua arah dan `success`. Petakan DTO ke `readonly InventoryItem[]` snake_case. Resolusi UUID dan skema sewa berasal dari server. Untuk transport hanya sewa harian dengan sumber unit fisik yang sah. |
| [Adapter lock](../../multi-partner-checkout/src/checkout/inventory-lock.adapter.ts) | Adapter sudah memecah malam dan hari, mengambil token dari `data.locks` serta menolak sewa per jam. Tolak pula `per_trip` sebelum lock karena inventory hanya mengenal `per_day`. Pastikan jenis, UUID lowercase, tanggal dan jumlah sesuai `normalizeItems`. |
| [CheckoutService.reserve](../../multi-partner-checkout/src/checkout/checkout.service.ts) | Kirim hasil pemetaan ke `validateAndReserve`. Ganti pemeriksaan `validInventoryResult` berbasis keranjang lama dengan pemeriksaan status dan detail per hari. Hindari memanggil `primaryDate` pada hasil. Gunakan `item_type`, `item_reference_id`, `visit_date` dan `quantity`. Sepakati format `checkout_details` untuk replay. Pastikan masa berlaku lock belum lewat setelah menunggu kunci PostgreSQL. |
| Lifecycle dan idempotensi | Advisory lock per user dan kunci idempotensi melindungi replay. Stok antaruser tetap memerlukan row lock inventory. Saat melepaskan atau mengonfirmasi reservasi, selaraskan `bookings.status` dan `expires_at` dengan keadaan hold. Perubahan `inventory_reservation_status` saja tidak memengaruhi perhitungan stok. |
| [Draft migrasi checkout](../../multi-partner-checkout/migrations/001_checkout_idempotency_and_details.sql) | Kolom idempotensi, fingerprint, status reservasi, token terenkripsi, detail dan tabel kompensasi berada di sisi checkout. Package inventory tidak membutuhkan migrasi tersebut untuk menghitung penggunaan. Belum ada migrasi bersama yang dijalankan selama pengujian ini. |

Checkout memiliki transaksi dari awal hingga pelepasan client. Gunakan `SERIALIZABLE` secara konsisten sesuai arsitektur atau `READ COMMITTED` bila seluruh penulis mengunci baris master lalu membaca ulang. Jangan mencampur keduanya. Untuk `40001` atau `40P01`, pemanggil menangani rollback serta retry transaksi penuh secara terbatas dan idempoten. Periksa hasil commit yang ambigu sebelum melepas lock Redis. Jangan memulai pembayaran dari hasil validasi saja.

## Pengujian paket

Dari `production-api`, jalankan `npm ci`, `npm run typecheck`, `npm run build`, lalu `npm run test:unit`. Untuk `npm run test:integration`, siapkan `INVENTORY_TEST_DATABASE_URL` yang menunjuk database khusus tes. `npm test` menjalankan kedua kelompok dan melaporkan tes PostgreSQL yang dilewati bila URL tidak tersedia. Lihat [laporan pengujian](INVENTORY_TEST_REPORT.md).

## Data historis dan koordinasi sebelum produksi

- **Squad 2** perlu menyelaraskan [confirmBookingTickets dan getAvailability](../../../Sprint-4/production-api/src/reservations/reservations.service.ts) yang hanya menghitung `paid` dan `confirmed`. Jalur lama bisa menjual tiket yang masih ditahan. Konfirmasi paket, webhook pembayaran dan perpanjangan hold harus mengikuti protokol yang sama. Jangan mengaktifkan kembali hold kedaluwarsa tanpa validasi ulang. Jangan memvalidasi hold aktif sebagai checkout baru karena jumlahnya sudah dihitung.
- **Pemilik data booking** perlu mengaudit detail lama yang hanya mencatat tanggal awal, item paket tanpa detail produk, ID properti sebagai ID kamar, dan stok bersih yang mungkin sudah dipotong. `daily_quota` serta `total_stock` harus kapasitas kotor dan setiap penggunaan harus tercatat sekali per hari. Jangan menambahkan detail harian di samping baris lama tanpa rekonsiliasi. Tidak ada akses ke data historis produksi untuk memastikan prevalensi masalah ini.
- **Squad 1** perlu meneruskan pilihan tiket dan kamar yang benar. `apps/mobile/lib/domain/models/cart_item.dart` menyimpan `id`, `type`, `priceUnit`, `startDate`, `endDate` dan `duration`. `CartController` menggabungkan per tipe dan ID. `createBooking` masih tiruan. Pemetaan harus dilakukan sebelum pemanggilan, tanpa mempercayai stok atau harga dari perangkat.
- **Squad 3 dan 4** perlu memastikan katalog UUID yang digunakan dan menyelesaikan verifikasi stok di atas. Jangan menghubungkan `without_driver` ke `self_drive` atau ID lintas katalog tanpa pemetaan resmi.
- **Squad 5** menangani lock Redis Issue #30. Kode di `Squad-5/sprint 5/inventory-lock/backend` memakai `POST /api/v1/inventory/lock` dengan `userId` dan `items[{itemType,itemId,date,quantity}]`. Kunci `lock:inventory:{item_type}:{item_id}:{date}` berlaku default 900.000 ms. Gunakan `reservationId` dan `lockTokens` pada `/confirm` atau `/release` di bawah prefix yang sama. Orkestrator perlu menyelaraskan TTL, status dan kompensasi ketika transaksi gagal. Modul tersebut masih memakai data inventory mock serta mendukung fallback memori. Service ini tidak memanggil Redis dan tidak mengurangi stok Redis dua kali.

Gunakan `data.expiresAt` yang mengikuti lock paling awal kedaluwarsa. Simpan referensi lock dengan aman untuk tahap pembayaran. Jangan mengirim token internal ke perangkat.

| Flutter | Pemetaan ke inventory |
| --- | --- |
| destination | Tentukan `ticket_id` dari destinasi, kategori pengunjung dan hari. Gunakan tanggal kunjungan lokal. |
| accommodation | Pilih `room_id` yang benar. Tanggal masuk dan keluar berasal dari `startDate` dan `endDate`. |
| transport | Verifikasi UUID layanan dan skema dari server. Untuk `perDay` kirim `per_day` dan tanggal akhir eksklusif dari tanggal awal ditambah durasi hari positif. |

## Usulan database terpisah, belum diterapkan

1. Sepakati indeks gabungan `booking_items(item_type, item_reference_id, visit_date, booking_id)` setelah memeriksa rencana kueri. Indeks dapat memperpendek waktu memegang lock dengan tambahan biaya tulis untuk seluruh penulis booking.
2. Bila ada pemeliharaan armada, penutupan kamar atau stok musiman, rancang kalender dengan kunci unik UUID dan tanggal serta definisi stok kotor. Squad 3, Squad 4 dan layanan pencarian perlu membaca sumber yang sama. Untuk slot jam dan rute, sepakati rentang waktu, zona waktu dan sumber daya yang berbagi unit sebelum membuka dukungan.
3. Audit dan petakan data historis yang hanya menyimpan tanggal awal sebelum beralih ke detail harian. Jika rekonsiliasi finansial membutuhkan satu baris harga per periode, sepakati penyimpanan alokasi terpisah bersama pemilik booking dan payout.
