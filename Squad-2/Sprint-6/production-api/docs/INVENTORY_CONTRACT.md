# Issue #27 - Kontrak inventory Squad 2

`InventoryValidationService` memvalidasi seluruh keranjang dan menahan row lock melalui transaksi checkout. Hasil `validated_and_locked` belum menyimpan reservasi. Package ini tidak menyediakan pengelolaan stok.

## Integrasi NestJS

Build package dengan `npm ci`, `npm run build`, lalu `npm pack`. Host menggunakan satu instalasi `@nestjs/common` 11 dan PostgreSQL pool yang sudah ada. `InventoryModule` menyediakan `TicketInventoryRepository`, `AccommodationInventoryRepository`, `TransportInventoryRepository`, dan `InventoryValidationService`.

```ts
const inventory = InventoryModule.register({ imports: [DatabaseModule] });
const checkout = CheckoutModule.register({
  imports: [DatabaseModule, inventory],
  inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService },
});
```

## Kontrak checkout

```ts
validateAndReserve(
  tx: PoolClient,
  items: readonly InventoryItem[],
): Promise<InventoryValidationResult>
```

`tx` adalah client transaksi milik checkout. Validator memakai client yang sama, tidak membuka transaksi, tidak melakukan commit/rollback, dan tidak melepas koneksi. Ia memeriksa semua item dan mengembalikan `{ status: 'validated_and_locked', items: InventoryDay[] }`; satu kegagalan menolak seluruh keranjang.

Item menggunakan kontrak snake_case:

- Ticket: `ticket_id`, `visit_date`, `quantity`.
- Accommodation: `room_id`, `check_in`, `check_out`, `quantity`.
- Transport: `transport_id`, `rental_scheme`, `price_unit: 'per_day'`, `start_date`, `end_date`, `quantity`.

Tiket memakai `destination_tickets.id` dan `daily_quota`; tiket harus aktif dan `day_type` harus sesuai tanggal. Accommodation memakai UUID `accommodation_rooms.id` dan `total_stock`, memeriksa tiap malam dengan check-in inklusif dan check-out eksklusif. Transport memakai `transport_services.id`, rental scheme yang cocok, dan satu row stok harian aktif untuk setiap tanggal sewa.

## Stok transport harian

Tabel `transport_inventory_daily` dibuat oleh [migration](../migrations/001_transport_inventory_daily.up.sql). Primary key-nya `(transport_id, service_date)` dan `total_units` adalah kapasitas fisik kotor tanpa default positif. Data kapasitas fisik aktual harus tersedia sebelum tanggal transport dapat dipesan. Row hilang, nilai tidak valid, stok nol, atau tanggal nonaktif ditolak. `capacity_passengers`, angka mock, dan data rekomendasi bukan sumber stok. Test database boleh memasukkan fixture stok eksplisit; migration tidak menambahkan seed produksi.

## Transaksi, locking, dan pemakaian

Validator mensyaratkan transaksi aktif `READ COMMITTED` atau `SERIALIZABLE`. Ia mengunci master ticket, room, dan transport secara deterministik, lalu mengunci row transport harian berdasarkan ID dan tanggal. Setelah lock, booking `paid`, `confirmed`, `completed`, dan `unpaid` yang belum kedaluwarsa mengurangi kapasitas. `cancelled`, `refunded`, dan unpaid kedaluwarsa diabaikan. Semua tanggal diperiksa. Kapasitas tersisa adalah kapasitas kotor dikurangi pemakaian aktif.

Checkout menyimpan normalized daily `booking_items` di transaksi yang sama. Checkout menangani idempotensi, retry, commit, rollback, expiry, dan lifecycle release. Jangan menggunakan client lain untuk validasi item checkout.

## Error

`InventoryError` adalah NestJS `HttpException` dengan `{ code, message, details }`. Detail driver dan kredensial tidak boleh diteruskan ke respons publik.

| HTTP | Kode | Kondisi |
| --- | --- | --- |
| 400 | `INVALID_INVENTORY_ITEM` | Input tidak sah |
| 404 | `INVENTORY_NOT_FOUND` | Master inventory tidak ditemukan |
| 409 | `INVENTORY_INACTIVE` | Tiket, layanan, atau tanggal transport nonaktif |
| 409 | `TICKET_DAY_MISMATCH`, `RENTAL_SCHEME_MISMATCH` | Hari tiket atau rental scheme tidak sesuai |
| 409 | `INSUFFICIENT_INVENTORY` | Kapasitas habis atau tidak cukup |
| 500 | `INVENTORY_TRANSACTION_REQUIRED` | Client bukan transaksi aktif atau isolasi tidak didukung |
| 503 | `INVENTORY_DATA_UNAVAILABLE` | Data kapasitas atau pemakaian tidak valid |
| 503 | `TRANSPORT_STOCK_UNAVAILABLE` | Daily stock hilang/tidak valid atau sewa harian tidak terverifikasi |

## Menjalankan tes

Gunakan `INVENTORY_TEST_DATABASE_URL` untuk database disposable. Tanpa URL tersebut, PostgreSQL integration tests tidak berjalan dan harus dilaporkan sebagai blocked.
