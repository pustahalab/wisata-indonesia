# Issue #27 · Kontrak inventory untuk Edward

`InventoryValidationService.validateAndReserve(tx, items)` memvalidasi dan mengunci stok selama transaksi pemanggil. Hasil `validated_and_locked` belum menyimpan reservasi. Service hanya menjalankan SELECT lewat satu `pg.PoolClient`. Hanya pemanggil yang membuka transaksi, menulis booking, melakukan commit atau rollback dan melepas client.

## Package dan integrasi NestJS

Kontrak final tim berada di [inventory.types.ts](../src/inventory/inventory.types.ts). Package privat `nusantarago-squad2-inventory` mengekspor [InventoryModule](../src/inventory/inventory.module.ts), service, ketiga repository, `InventoryError`, tipe kontrak, `normalizeItems` dan token konfigurasi melalui [src/index.ts](../src/index.ts). Tidak ada server, controller, pool atau tahap bootstrap.

Dari `Squad-2/Sprint-6/production-api`, jalankan `npm ci`, `npm run build` lalu `npm pack`. Pasang tarball hasilnya dari host dengan `npm install <path-ke-tarball>`. Entri runtime dan tipe adalah `dist/index.js` dan `dist/index.d.ts`. Gunakan satu instalasi runtime NestJS 11 agar filter host mengenali `InventoryError` sebagai `HttpException`. Peer dependencies lainnya adalah `pg ^8.23.1`, `reflect-metadata ^0.2.2` dan `rxjs ^7.8.1`. Untuk TypeScript gunakan `@types/pg` 8.23.1 seperti pengujian.

Contoh registrasi pada host checkout yang menggunakan [CheckoutModule.register](../../multi-partner-checkout/src/checkout/checkout.module.ts). Di sini `DatabaseModule` mewakili modul host yang mengekspor token `PG_POOL`. Checkout mengatur adapter Redis dan konfigurasi kuncinya sendiri.

```ts
import { InventoryModule, InventoryValidationService } from 'nusantarago-squad2-inventory';
import { CheckoutModule, INVENTORY_VALIDATION } from 'nusantarago-multi-partner-checkout';

const checkout = CheckoutModule.register({
  imports: [DatabaseModule, InventoryModule],
  inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService },
});
```

- `InventoryModule` mendaftarkan serta mengekspor `TicketInventoryRepository`, `AccommodationInventoryRepository`, `TransportInventoryRepository` dan `InventoryValidationService`. Alias `useExisting` mengacu ke instance yang sama.
- Impor biasa menolak transport dengan `TRANSPORT_STOCK_UNAVAILABLE`. Opsi `InventoryModule.register({ verified_daily_transport_stock: false })` memasang token `VERIFIED_DAILY_TRANSPORT_STOCK` di scope modul. Hanya konfigurasi server setelah audit [sumber stok fisik](INTEGRATION_NOTES.md#stok-kendaraan) boleh mengaktifkannya. Flag aktif saja tidak menyediakan kolom stok atau membuktikan unit fisik.
- Registrasi berhasil diuji terhadap checkout `9f88bbf`. Sebelum memakai alur reserve, sesuaikan [InventoryValidationPort](../../multi-partner-checkout/src/contracts/checkout.types.ts), pemetaan request, validasi hasil dan penulisan detail. Contoh registrasi ini hanya menghubungkan provider.

## Input final

Tanda tangan final adalah `validateAndReserve(tx: PoolClient, items: readonly InventoryItem[]): Promise<InventoryValidationResult>`. Contoh tiga item berikut memerlukan stok kendaraan terverifikasi.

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

- Array wajib berisi item. UUID mengikuti format Sprint 4 dan dinormalisasi ke huruf kecil. Jumlah per baris dan hasil gabungan per jenis, UUID dan tanggal wajib bilangan bulat 1–2.147.483.647 sesuai INT PostgreSQL.
- Gunakan tanggal kalender `YYYY-MM-DD`. Batas hari ini mengikuti Asia/Jakarta. Sabtu dan Minggu memakai tiket `weekend`, hari lainnya `weekday`. Kalender libur khusus belum tersedia.
- Periode memakai awal inklusif dan akhir eksklusif. Akhir wajib setelah awal. Batas pengaman ekspansi adalah 10.000 hari-item per panggilan sebelum penggabungan. Satu tiket pada satu tanggal dihitung satu hari-item berapa pun jumlahnya.
- Skema sewa harus cocok dengan `transport_services.rental_scheme` (`with_driver`, `self_drive`, `per_route`). Hanya layanan yang memang disewakan per hari dapat dikirim. Jangan membulatkan sewa per jam atau perjalanan menjadi satu hari.

## Pemetaan DTO Edward

Contoh untuk [CheckoutItem](../../multi-partner-checkout/src/contracts/checkout.types.ts) setelah validasi DTO dan resolusi ID katalog. Gunakan UUID produk sebenarnya. `itemId` destinasi atau properti tidak bisa langsung dipakai. Pada contoh ini, `catalog` adalah data layanan dari server yang telah dicocokkan dengan ID. Repository memeriksanya lagi di bawah lock.

```ts
function toInventory(
  item: CheckoutItem,
  catalog?: { id: string; rental_scheme: RentalScheme; price_unit: string },
): InventoryItem {
  const { itemId, quantity } = item;
  switch (item.type) {
    case 'ticket':
      return { item_type: 'ticket', ticket_id: itemId, visit_date: item.visitDate, quantity };
    case 'accommodation':
      return { item_type: 'accommodation', room_id: itemId, quantity,
        check_in: item.checkInDate, check_out: item.checkOutDate };
    case 'transport': {
      if (!catalog || catalog.id.toLowerCase() !== itemId.toLowerCase() ||
          catalog.price_unit !== 'per_day' || item.priceUnit !== 'per_day' ||
          !Number.isSafeInteger(item.duration) || item.duration < 1 || item.duration > 10_000) {
        throw new InventoryError('INVALID_INVENTORY_ITEM', 'Layanan atau durasi tidak sesuai');
      }
      const end = new Date(item.startDate + 'T00:00:00Z');
      end.setUTCDate(end.getUTCDate() + item.duration);
      return { item_type: 'transport', transport_id: itemId, quantity,
        price_unit: 'per_day', rental_scheme: catalog.rental_scheme,
        start_date: item.startDate, end_date: end.toISOString().slice(0, 10) };
    }
  }
}
```

Gunakan hasil pemetaan untuk seluruh keranjang. Sebelum mengambil lock Redis, adapter dapat memakai [normalizeItems](../src/inventory/inventory-items.ts) pada input tersebut untuk membentuk kunci harian. Tetap kirim `InventoryItem[]` ke service, karena `InventoryDay[]` adalah format hasil.

## Hasil dan penyimpanan

`InventoryValidationResult` berisi `{ status: 'validated_and_locked', items: InventoryDay[] }`. Periksa `result.status`. Tidak ada field `success`. Jangan membandingkan panjang output dengan panjang request. Duplikat dapat menyusut dan periode dapat menghasilkan banyak baris.

Contoh di atas menghasilkan lima baris. Simpan satu detail per kombinasi jenis, UUID dan tanggal.

| item_type | item_reference_id | visit_date | quantity | rental_scheme |
| --- | --- | --- | ---: | --- |
| ticket | ticket_id | 2099-06-01 | 3 | — |
| accommodation | room_id | 2099-06-01 | 2 | — |
| accommodation | room_id | 2099-06-02 | 2 | — |
| transport | transport_id | 2099-06-01 | 1 | with_driver |
| transport | transport_id | 2099-06-02 | 1 | with_driver |

| Field hasil | Cara pakai |
| --- | --- |
| `item_type` | `ticket`, `accommodation`, atau `transport` |
| `item_reference_id` | UUID tiket, tipe kamar atau layanan yang telah dikunci |
| `visit_date` | Tanggal kunjungan, malam atau hari sewa |
| `quantity` | Total permintaan hari itu |
| `rental_scheme` | Metadata transport. Kolom ini tidak ada di booking_items |

Panggil sekali untuk seluruh keranjang **sebelum** menulis detail baru. Simpan empat field pertama per baris dalam `booking_items` memakai `tx` yang sama. Tambahkan `booking_id`, `price_per_unit` dan `subtotal` dari sumber harga tepercaya. Jangan mengalikan durasi lagi saat menulis nilai harian. Simpan metadata asal secara terpisah bila perlu karena hasil gabungan tidak dapat memulihkan periode asal secara unik. Pastikan `expires_at` hold `unpaid` masih berlaku setelah menunggu lock dan sebelum commit. Commit tanpa penulisan detail melepas kunci tanpa mengurangi stok.

## Urutan penguncian dan stok

Service memeriksa `tx.getTransactionStatus() === 'T'` sebelum SELECT pertama. Client idle, gagal, atau tanpa metode ini ditolak. Tunggu operasi sebelumnya selesai. Pemanggil tetap wajib menangani error driver asli, termasuk `25P02` bila transaksi sudah gagal sebelum status client diperbarui.

1. Urutkan hasil menurut tiket, kamar, kendaraan, lalu UUID dan tanggal. Kunci baris master tiap jenis dalam urutan UUID dengan `FOR UPDATE`. Setiap UUID hanya dikunci sekali per jenis.
2. Setelah memperoleh lock untuk jenis itu, jalankan SELECT terpisah atas pasangan UUID dan tanggal. Jumlahkan kuantitas untuk `paid`, `confirmed`, `completed`, dan `unpaid` dengan `expires_at > statement_timestamp()`. Abaikan `cancelled`, `refunded` serta hold yang sudah kedaluwarsa.
3. Kurangi pemakaian dari kapasitas kotor per hari. Gunakan `destination_tickets.daily_quota` dan `accommodation_rooms.total_stock`. Stok kamar mengikuti tipe kamar pada induk yang valid. Skema dasar belum mencatat penutupan atau pemeliharaan kamar per tanggal. Transport memerlukan sumber unit fisik terverifikasi di luar skema dasar.
4. Hentikan validasi saat satu tanggal gagal. Semua lock bertahan sampai transaksi pemanggil diselesaikan.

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
| 503 | INVENTORY_DATA_UNAVAILABLE, TRANSPORT_STOCK_UNAVAILABLE | Stok, status layanan atau satuan harian tidak dapat diverifikasi. Stok sah 0 menghasilkan 409 |

## Verifikasi

Jalankan `npm run typecheck`, `npm run build` dan `npm run test:unit` dari direktori package. Atur `INVENTORY_TEST_DATABASE_URL` hanya ke PostgreSQL disposable sebelum `npm run test:integration` atau `npm test`. Tanpa URL itu, tes PostgreSQL dilewati. Lihat [catatan integrasi](INTEGRATION_NOTES.md) untuk prasyarat data dan [hasil pengujian](INVENTORY_TEST_REPORT.md) untuk batas bukti konkurensi.
