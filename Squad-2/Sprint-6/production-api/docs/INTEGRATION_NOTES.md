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
3. Setelah penguncian tiap jenis, baca pemakaian dalam pernyataan terpisah untuk pasangan UUID dan tanggal yang diminta. Ketersediaan harian adalah `daily_quota`, `total_stock` atau `available_units` dikurangi jumlah `booking_items.quantity` yang berlaku. Kapasitas tamu dan penumpang tidak ikut dihitung.
4. Hitung `paid`, `confirmed`, `completed`, dan `unpaid` dengan `expires_at > statement_timestamp()`. Waktu diperiksa setelah menunggu lock. Abaikan `cancelled`, `refunded` dan `unpaid` kedaluwarsa. Enum target tidak memiliki status `expired`.
5. Jika satu tanggal gagal, hentikan validasi. Kunci tetap dipegang transaksi induk hingga pemanggil menyelesaikannya. Lihat [kontrak Edward](INVENTORY_CONTRACT.md).

## Koordinasi sebelum produksi

- **Edward dan Squad 2** perlu menyepakati tipe input internal, zona waktu, kebijakan hold, satu baris per hari dan tingkat isolasi. Semua penulis termasuk konfirmasi paket, webhook pembayaran dan perpanjangan hold harus mengikuti protokol yang sama. Sprint 4 hanya menghitung `paid` dan `confirmed`. Tanpa penyelarasan, jalur itu bisa menjual kuota yang sedang ditahan. Jangan mengaktifkan kembali hold kedaluwarsa tanpa validasi ulang. Hindari menghitung ulang hold aktif milik booking yang sama. Service ini ditujukan untuk checkout baru.
- **Squad 1** perlu meneruskan pilihan tiket dan kamar yang benar. `apps/mobile/lib/domain/models/cart_item.dart` menyimpan `id`, `type`, `priceUnit`, `startDate`, `endDate` dan `duration`. `CartController` menggabungkan per tipe dan ID. `createBooking` masih tiruan. Pemetaan harus dilakukan sebelum pemanggilan, tanpa mempercayai stok atau harga dari perangkat.
- **Squad 3 dan 4** perlu memastikan katalog yang digunakan. Satu instalasi tidak dapat langsung memakai dua skema bernama sama. Pastikan `total_stock` adalah stok kotor, cek data historis per malam dan validasi setiap nilai `available_units` sebelum mengaktifkan token transport. Jika data stok sudah dipotong atau tanggal tidak lengkap, pengurangan ulang dapat salah. Sewa per jam dan per perjalanan masih terblokir.
- **Squad 5** menangani lock Redis Issue #30. Kode di `Squad-5/sprint 5/inventory-lock/backend` memakai `POST /api/v1/inventory/lock` dengan `userId` dan `items[{itemType,itemId,date,quantity}]`. Kunci `lock:inventory:{item_type}:{item_id}:{date}` berlaku default 900.000 ms. Gunakan `reservationId` dan `lockTokens` pada `/confirm` atau `/release` di bawah prefix yang sama. Orkestrator perlu menyelaraskan TTL, status dan kompensasi ketika transaksi gagal. Modul tersebut masih memakai data inventory mock serta mendukung fallback memori. Service ini tidak memanggil Redis dan tidak mengurangi stok Redis dua kali.

| Flutter | Pemetaan ke inventory |
| --- | --- |
| destination | Tentukan `ticket_id` dari destinasi, kategori pengunjung dan hari. Gunakan tanggal kunjungan lokal. |
| accommodation | Pilih `room_id` yang benar. Tanggal masuk dan keluar berasal dari `startDate` dan `endDate`. |
| transport | Verifikasi UUID layanan dan skema dari server. Untuk `perDay` kirim `per_day` dan tanggal akhir eksklusif dari tanggal awal ditambah durasi hari positif. |

## Usulan database terpisah, belum diterapkan

1. Sepakati indeks gabungan `booking_items(item_type, item_reference_id, visit_date, booking_id)` setelah memeriksa rencana kueri. Indeks dapat memperpendek waktu memegang lock dengan tambahan biaya tulis untuk seluruh penulis booking.
2. Bila ada pemeliharaan armada, penutupan kamar atau stok musiman, rancang kalender dengan kunci unik UUID dan tanggal serta definisi stok kotor. Squad 3, Squad 4 dan layanan pencarian perlu membaca sumber yang sama. Untuk slot jam dan rute, sepakati rentang waktu, zona waktu dan sumber daya yang berbagi unit sebelum membuka dukungan.
3. Audit dan petakan data historis yang hanya menyimpan tanggal awal sebelum beralih ke detail harian. Jika rekonsiliasi finansial membutuhkan satu baris harga per periode, sepakati penyimpanan alokasi terpisah bersama pemilik booking dan payout.
