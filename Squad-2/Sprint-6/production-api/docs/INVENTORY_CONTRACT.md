# Issue #27 · Kontrak inventory Squad 2

[InventoryValidationService](../src/inventory/inventory-validation.service.ts) memvalidasi seluruh keranjang dan menahan lock melalui transaksi checkout. Hasil `validated_and_locked` belum menyimpan reservasi. [TransportInventoryStockService](../src/inventory/transport-inventory-stock.service.ts) adalah operasi terpisah untuk mengatur kapasitas mitra.

## Import NestJS

Build dari `Squad-2/Sprint-6/production-api` dengan `npm ci`, `npm run build`, lalu `npm pack`. Pasang tarball ke host. JavaScript dan deklarasi ada di `dist/index.js` dan `dist/index.d.ts`. Gunakan satu instalasi `@nestjs/common` 11, `pg` 8.23.1, `reflect-metadata` dan `rxjs` sesuai peer dependencies. Pengujian TypeScript memakai `@types/pg` 8.23.1.

Contoh berikut memakai modul database host yang mengekspor token `PG_POOL`. Impor objek modul inventory yang sama juga pada modul host yang memanggil pengelolaan stok.

```ts
import { InventoryModule, InventoryValidationService } from 'nusantarago-squad2-inventory';
import { CheckoutModule, INVENTORY_VALIDATION } from 'nusantarago-multi-partner-checkout';

const inventory = InventoryModule.register({ imports: [DatabaseModule] });
const checkout = CheckoutModule.register({
  imports: [DatabaseModule, inventory],
  inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService },
});
// Pada modul host gunakan imports: [inventory, checkout].
```

[InventoryModule](../src/inventory/inventory.module.ts) menyediakan dan mengekspor `TicketInventoryRepository`, `AccommodationInventoryRepository`, `TransportInventoryRepository`, `InventoryValidationService` dan `TransportInventoryStockService`. Jika pool global, impor `InventoryModule` langsung. Konstanta `INVENTORY_PG_POOL` dari package bernilai `'PG_POOL'`. Tanpa pool, validasi checkout tetap memakai client dari pemanggil, sedangkan operasi pengelolaan stok ditolak dengan 503. Flag stok transport lama telah dihapus.

## Checkout

Sumber tipe publik ada di [inventory.types.ts](../src/inventory/inventory.types.ts). [Port checkout](../../multi-partner-checkout/src/contracts/checkout.types.ts) memakai kontrak snake_case yang sama.

```ts
validateAndReserve(
  tx: PoolClient,
  items: readonly InventoryItem[],
): Promise<InventoryValidationResult>
```

Contoh input untuk tanggal ketika tiket weekday masih aktif dan kedua hari kendaraan sudah dikonfigurasi oleh pemilik.

```ts
const items: InventoryItem[] = [
  { item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111',
    visit_date: '2099-06-01', quantity: 3 },
  { item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222',
    check_in: '2099-06-01', check_out: '2099-06-03', quantity: 2 },
  { item_type: 'transport', transport_id: 'cccccccc-3333-4333-8333-333333333333',
    rental_scheme: 'with_driver', price_unit: 'per_day',
    start_date: '2099-06-01', end_date: '2099-06-03', quantity: 1 },
];
const result = await inventoryValidationService.validateAndReserve(tx, items);
```

Output berbentuk `{ status: 'validated_and_locked', items: InventoryDay[] }`. Contoh menghasilkan lima baris. Setiap baris memuat `item_type`, `item_reference_id`, `visit_date`, `quantity` dan, khusus transport, `rental_scheme`.

| Jenis | Referensi inventory | Tanggal penggunaan | Jumlah per baris |
| --- | --- | --- | ---: |
| ticket | destination_tickets.id | 1 Juni | 3 |
| accommodation | accommodation_rooms.id | 1 dan 2 Juni | 2 |
| transport | transport_services.id | 1 dan 2 Juni | 1 |

- Gunakan UUID produk sebenarnya. ID destinasi dan properti tidak mewakili tiket atau tipe kamar. UUID dinormalisasi ke huruf kecil.
- Tanggal kalender `YYYY-MM-DD` tidak boleh sebelum hari ini di Asia/Jakarta. Tiket berlaku sehari. Rentang kamar dan sewa memakai awal inklusif, akhir eksklusif. Batas ekspansi sebelum penggabungan adalah 10.000 hari-item per panggilan.
- Kuantitas wajib integer 1–2.147.483.647, termasuk setelah menggabungkan duplikat dan irisan per jenis, UUID dan tanggal. Tolak skema sewa yang bertentangan pada tanggal sama. DTO checkout dapat memberlakukan batas lebih ketat.
- Panggil sekali untuk seluruh keranjang sebelum penulisan. Checkout menyimpan satu `booking_items` per hasil harian dengan client yang sama dan mengelola idempotensi, harga, masa berlaku, commit, rollback dan pelepasan koneksi. Commit tanpa penulisan detail hanya melepas lock. Jangan menggandakan durasi saat menghitung subtotal.

## Urutan lock dan penggunaan

Client wajib menunjukkan `getTransactionStatus() === 'T'`. Gunakan `READ COMMITTED` atau `SERIALIZABLE` secara konsisten pada jalur pemesanan. `REPEATABLE READ` ditolak. Inventory tidak membuka transaksi checkout atau mengubah tingkat isolasinya.

1. Kunci master tiket, kamar, kemudian transport dengan `ORDER BY id FOR UPDATE` per jenis. Setiap UUID hanya dikunci sekali. Untuk transport, kunci pula `transport_inventory_daily` berurutan menurut UUID dan tanggal.
2. Setelah lock tiap jenis diperoleh, jalankan SELECT terpisah atas `booking_items` dan `bookings` menurut jenis dan pasangan UUID serta tanggal. Hitung `paid`, `confirmed`, `completed` dan `unpaid` dengan `expires_at > statement_timestamp()`. Abaikan `cancelled`, `refunded` dan hold kedaluwarsa.
3. Ketersediaan adalah kapasitas kotor hari itu dikurangi pemakaian sah, minimum nol. Validasi seluruh tanggal. Satu kegagalan menghentikan checkout dan pemanggil wajib rollback. Error SQLSTATE seperti `40001` dan `40P01` perlu ditangani pemanggil termasuk saat commit. Ulangi seluruh transaksi secara terbatas dan idempoten bila aman.

## Pengelolaan stok transport

Jalankan [migration up](../migrations/001_transport_inventory_daily.up.sql) melalui proses deployment yang disetujui. Host wajib memperoleh identitas dari sesi atau token terverifikasi. Jangan mengambil identitas pemilik dari body. Tidak ada endpoint publik dalam package ini.

```ts
const updated = await stockService.setDailyStock(
  principal.id, transport_id, service_date, total_units, is_active,
);
```

- Injeksi `TransportInventoryStockService` di host. Kirim satu tanggal per panggilan, jumlah fisik kotor integer 0–2.147.483.647 dan boolean eksplisit. Gunakan proses ini sebelum checkout diizinkan untuk tanggal tersebut.
- Service membuka transaksi pengelolaan sendiri di pool host. Ia memverifikasi hubungan user, partner dan layanan, mengunci layanan serta tanggal, membaca penggunaan aktif dan melakukan upsert. Hasil `TransportDailyStock` memuat empat field stok serta `updated_by_user_id` dan `updated_at`. Jangan memanggilnya dari dalam transaksi checkout.
- Dilarang mengurangi kapasitas di bawah pemakaian atau menonaktifkan hari yang masih digunakan. Tidak tersedia operasi hapus. Gunakan stok nol atau nonaktif bila tidak ada pemakaian. Lihat [aturan operasional](INTEGRATION_NOTES.md) untuk batas sumber data.

## Error

`InventoryError` adalah NestJS `HttpException`. Respons berisi `{ code, message, details }`. Detail dapat memuat indeks input, referensi, tanggal, jumlah, `available` atau `used`. Host harus menyembunyikan detail driver dan kredensial dari respons publik.

| HTTP | Kode | Kondisi |
| --- | --- | --- |
| 400 | INVALID_INVENTORY_ITEM | Input tidak sah |
| 403 | TRANSPORT_STOCK_FORBIDDEN | Identitas tidak memiliki layanan yang diminta |
| 404 | INVENTORY_NOT_FOUND | Master inventory tidak ditemukan ketika checkout |
| 409 | INVENTORY_INACTIVE | Tiket, layanan atau tanggal transport nonaktif |
| 409 | TICKET_DAY_MISMATCH, RENTAL_SCHEME_MISMATCH | Produk tidak sesuai hari atau skema |
| 409 | INSUFFICIENT_INVENTORY | Stok sah nol atau kurang dari permintaan |
| 409 | TRANSPORT_STOCK_IN_USE | Perubahan stok melanggar pemakaian aktif |
| 500 | INVENTORY_TRANSACTION_REQUIRED | Client tidak dalam transaksi aktif atau isolasi ditolak |
| 503 | INVENTORY_DATA_UNAVAILABLE | Stok atau agregat pemakaian tidak valid |
| 503 | TRANSPORT_STOCK_UNAVAILABLE | Tabel atau tanggal belum tersedia, stok harian tidak valid, satuan harian tidak terbukti, atau pool pengelolaan tidak tersedia |

Lihat [laporan pengujian](INVENTORY_TEST_REPORT.md) untuk perintah dan hasil pengujian.
