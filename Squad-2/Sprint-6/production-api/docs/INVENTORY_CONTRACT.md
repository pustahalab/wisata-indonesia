# Issue #27 · Kontrak inventory untuk Edward

`InventoryValidationService.validateAndReserve(tx, items)` memvalidasi dan mengunci stok selama transaksi pemanggil. Hasil `validated_and_locked` belum menyimpan reservasi. Service hanya menjalankan SELECT lewat satu `pg.PoolClient`. Hanya pemanggil yang membuka transaksi, menulis booking, melakukan commit atau rollback dan melepas client.

## Integrasi NestJS

Daftarkan `TicketInventoryRepository`, `AccommodationInventoryRepository`, `TransportInventoryRepository` dan `InventoryValidationService` sebagai provider pada modul yang memuat CheckoutService. Impor kelas dari `src/inventory/`. Tidak perlu pool kedua. Gunakan `pg` dan `@types/pg` dari lockfile Sprint 6 (8.23.1) untuk pemeriksaan `getTransactionStatus()`.

Transport secara default mengembalikan `TRANSPORT_STOCK_UNAVAILABLE`. Setelah data Issue #28 diverifikasi sebagai **jumlah unit fisik per hari sebelum dikurangi booking**, daftarkan juga provider berikut pada modul yang sama. Token diekspor dari `transport-inventory.repository.ts`. Jangan mengambil nilai ini dari request.

```ts
{ provide: VERIFIED_DAILY_TRANSPORT_STOCK, useValue: true }
```

## Input internal

Tipe `InventoryItem` di [inventory.types.ts](../src/inventory/inventory.types.ts) adalah kontrak internal yang diusulkan. Belum ada DTO checkout Edward di branch ini. Bentuk contoh berikut memerlukan stok kendaraan terverifikasi.

```ts
const items: InventoryItem[] = [
  { item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111',
    quantity: 3, visit_date: '2099-06-01' },
  { item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222',
    quantity: 2, check_in: '2099-06-01', check_out: '2099-06-03' },
  { item_type: 'transport', transport_id: 'cccccccc-3333-4333-8333-333333333333',
    rental_scheme: 'with_driver', price_unit: 'per_day', quantity: 1,
    start_date: '2099-06-01', end_date: '2099-06-03' },
];
const result = await inventoryValidationService.validateAndReserve(tx, items);
```

- Array wajib berisi item. UUID mengikuti format Sprint 4 dan dinormalisasi ke huruf kecil. Jumlah harus bilangan bulat positif. Total per jenis, UUID dan tanggal harus muat di INT PostgreSQL.
- Gunakan tanggal kalender `YYYY-MM-DD`. Batas hari ini mengikuti Asia/Jakarta. Sabtu dan Minggu memakai tiket `weekend`, hari lainnya `weekday`. Kalender libur khusus belum tersedia.
- Periode memakai awal inklusif dan akhir eksklusif. Akhir wajib setelah awal. Batas pengaman ekspansi adalah 10.000 hari-item per panggilan sebelum penggabungan. Satu tiket pada satu tanggal dihitung satu hari-item berapa pun jumlahnya.
- Skema sewa harus cocok dengan `transport_services.rental_scheme` (`with_driver`, `self_drive`, `per_route`). Hanya layanan yang memang disewakan per hari dapat dikirim. Jangan membulatkan sewa per jam atau perjalanan menjadi satu hari.

## Hasil dan penyimpanan

`InventoryValidationResult` berisi `{ status: 'validated_and_locked', items: InventoryDay[] }`. Contoh menghasilkan lima baris. Dua kamar pada tanggal 1 dan 2 menghasilkan dua baris masing-masing berjumlah dua. Dua periode yang beririsan dijumlahkan hanya pada tanggal yang sama.

| Field hasil | Cara pakai |
| --- | --- |
| `item_type` | `ticket`, `accommodation`, atau `transport` |
| `item_reference_id` | UUID tiket, tipe kamar atau layanan yang telah dikunci |
| `visit_date` | Tanggal kunjungan, malam atau hari sewa |
| `quantity` | Total permintaan hari itu |
| `rental_scheme` | Metadata transport. Kolom ini tidak ada di booking_items |

Panggil sekali untuk seluruh keranjang **sebelum** menulis detail baru. Simpan empat field pertama per baris dalam `booking_items` memakai `tx` yang sama. Tambahkan `booking_id`, `price_per_unit` dan `subtotal` dari sumber harga tepercaya. Jangan mengalikan durasi lagi saat menulis nilai harian. Booking `unpaid` harus mempunyai `expires_at` yang masih berlaku. Commit tanpa penulisan tersebut melepas kunci tanpa mengurangi stok.

## Transaksi dan error

Gunakan satu tingkat isolasi yang konsisten untuk semua penulis. Rekomendasi arsitektur adalah `SERIALIZABLE`. Tangani SQLSTATE `40001` dan `40P01` termasuk saat commit. Setelah rollback, ulangi **seluruh transaksi** secara terbatas dengan idempotensi. Hindari efek eksternal sebelum commit. Alternatif `READ COMMITTED` memerlukan semua penulis mengikuti kunci yang sama dan membaca ulang setelah memperoleh kunci. Jangan mencampur keduanya untuk stok yang sama. `REPEATABLE READ` ditolak karena snapshot lama dapat melewatkan booking transaksi sebelumnya.

Setiap kegagalan wajib diikuti rollback pemanggil. `InventoryError` mewarisi NestJS `HttpException`. Baca `error.code`, `error.details`, `error.getStatus()` atau `error.getResponse()` yang berisi `{ code, message, details }`. Error PostgreSQL diteruskan utuh untuk penanganan internal. Hindari mengirim detail SQL ke pengguna.

| HTTP | Kode | Arti |
| --- | --- | --- |
| 400 | INVALID_INVENTORY_ITEM | Input salah, `details.index` berbasis nol bila relevan |
| 404 | INVENTORY_NOT_FOUND | UUID tidak ditemukan |
| 409 | INVENTORY_INACTIVE, TICKET_DAY_MISMATCH, RENTAL_SCHEME_MISMATCH | Produk tidak sesuai permintaan |
| 409 | INSUFFICIENT_INVENTORY | `details` berisi baris harian yang gagal serta `available` sebelum permintaan |
| 500 | INVENTORY_TRANSACTION_REQUIRED | Transaksi tidak aktif atau tingkat isolasi tidak didukung |
| 503 | INVENTORY_DATA_UNAVAILABLE, TRANSPORT_STOCK_UNAVAILABLE | Stok tidak valid atau belum terverifikasi |

Lihat [catatan integrasi](INTEGRATION_NOTES.md) untuk prasyarat data dan [hasil pengujian](INVENTORY_TEST_REPORT.md) untuk batas bukti konkurensi.
