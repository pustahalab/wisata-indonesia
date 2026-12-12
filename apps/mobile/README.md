# NusantaraGo Mobile App (Flutter)

Aplikasi mobile lintas platform (iOS & Android) untuk wisatawan dan aplikasi pemindai tiket mitra.
Dikelola bersama oleh Squad 1, Squad 2, Squad 3, dan Squad 4.

## Setup (Squad 1, Issue #26)

Prasyarat: Flutter SDK versi stabil (cek dengan `flutter --version`).

    cd apps/mobile
    flutter pub get
    flutter analyze
    flutter test

Catatan: klien API untuk destinasi terdekat, pencarian, dan proximity (penginapan dan transportasi) sudah tersedia. Aplikasi saat ini memakai data tiruan (`MockTripApi` dan `MockDestinationSearch`, lihat `lib/main.dart`), dan pemesanan belum punya endpoint.

## Panduan pemakaian untuk layar (Issue #26)

### Struktur

| Berkas                                                  | Fungsi                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------- |
| `lib/domain/models/cart_item.dart`                      | Satu baris keranjang (destinasi, transportasi, atau penginapan)       |
| `lib/ui/features/cart/view_models/cart_controller.dart` | State keranjang, disimpan di perangkat                                |
| `lib/domain/models/nearby_destination.dart`             | Hasil pencarian destinasi terdekat                                    |
| `lib/data/repositories/trip_api.dart`                   | Antarmuka API dan `TripApiException`                                  |
| `lib/data/repositories/mock_trip_api.dart`              | Data tiruan untuk layar dan demo                                      |
| `lib/data/repositories/http_trip_api.dart`              | Klien API yang sebenarnya                                             |
| `lib/domain/models/proximity.dart`                      | Penginapan, transportasi, dan hasil proximity                         |
| `lib/domain/models/destination_search.dart`             | Hasil pencarian destinasi dan paket                                   |
| `lib/domain/models/json_helpers.dart`                   | Pembantu pembacaan JSON                                               |
| `lib/ui/features/trip/`                                 | Layar telusur, penginapan dan kendaraan terdekat, antarmuka pencarian |
| `lib/ui/features/cart/views/`                           | Layar keranjang, checkout, dan fungsi tambah ke keranjang             |
| `lib/main.dart`                                         | Menyambungkan layar dengan `MockTripApi` dan `MockDestinationSearch`  |
| `test/`                                                 | Unit test keranjang dan API, serta widget test layar                  |

### Keranjang (`CartController`)

`CartController` adalah `ChangeNotifier`. Panggil `load()` sekali saat layar mulai, supaya keranjang yang tersimpan ikut terbaca.

| Kebutuhan layar             | Fungsi atau properti                                                |
| --------------------------- | ------------------------------------------------------------------- |
| Muat keranjang tersimpan    | `await load()`                                                      |
| Tambah item                 | `await add(item)`; kalau `key` sama, jumlahnya ditambah             |
| Ubah jumlah                 | `await updateQuantity(key, jumlah)`; jumlah ≤ 0 menghapus item      |
| Ubah tanggal                | `await updateDate(key, tanggal)`; ditolak kalau tanggal sudah lewat |
| Hapus item                  | `await remove(key)`                                                 |
| Kosongkan keranjang         | `await clear()`                                                     |
| Daftar item                 | `items` (tidak bisa diubah langsung)                                |
| Keranjang kosong?           | `isEmpty`                                                           |
| Total unit                  | `totalQuantity`                                                     |
| Total harga (Rupiah, `int`) | `totalPrice`                                                        |

`add`, `updateQuantity`, dan `updateDate` mengembalikan `String?`: pesan error kalau ditolak (jumlah melebihi kapasitas atau tanggal sudah lewat), atau `null` kalau berhasil. Tampilkan pesannya ke pengguna, misalnya lewat `SnackBar`.

`CartItem` punya `id`, `type` (`CartItemType.destination`, `transport`, atau `accommodation`), `name`, `unitPrice` (Rupiah), `quantity` (default 1), `date` (tanggal kunjungan, check-in, atau keberangkatan; boleh kosong), dan `capacity` (batas jumlah maksimal; boleh kosong, artinya tanpa batas). `key` berbentuk `tipe:id`, jadi id yang sama boleh ada di tipe berbeda. Gunakan `key` untuk `updateQuantity`, `updateDate`, dan `remove`.

```dart
final cart = CartController();
await cart.load();

final error = await cart.add(CartItem(
  id: 'stay-1',
  type: CartItemType.accommodation,
  name: 'Homestay contoh',
  unitPrice: 250000,
  quantity: 2,
  capacity: 4,
  date: DateTime(2026, 12, 20),
));
if (error != null) {
  // tampilkan pesan error ke pengguna
}

// Ubah tanggal item yang sudah ada:
await cart.updateDate('accommodation:stay-1', DateTime(2026, 12, 25));

// Di widget, layar ikut diperbarui saat keranjang berubah:
ListenableBuilder(
  listenable: cart,
  builder: (context, _) => Text('Total: ${cart.totalPrice}'),
);
```

### API (`TripApi`)

Layar cukup bergantung pada `TripApi`. Pilih implementasinya di satu tempat:

```dart
// Demo dan pengembangan layar (tanpa backend):
final TripApi api = MockTripApi();

// Backend sungguhan (alamat diminta ke tim backend):
// final TripApi api = HttpTripApi(baseUrl: 'http://<alamat-backend>');

final destinasi = await api.nearbyDestinations(-7.7889, 110.3633, radiusM: 5000, limit: 20);
```

| Fungsi                                                                        | Status                                                                                                                       |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `nearbyDestinations(lat, lng, {radiusM, limit})`                              | Klien nyata (`/api/v1/destinations/nearby`) dan tiruan                                                                       |
| `searchDestinations(query, {page, limit, onlyWithPackages})`                  | Klien nyata (`/api/v1/destinations/search`) dan tiruan; hasil memuat paket dan skor                                          |
| `proximity(idOrSlug, {radiusM, limit, type, accommodationType, vehicleType})` | Klien sesuai kontrak dan respons server #21 (`Squad-1/sprint-5/proximity`) dan tiruan; aplikasi belum disambungkan ke server |
| `createBooking(items)`                                                        | Tiruan saja (kode `NGO-MOCK-0001`)                                                                                           |

Kesalahan dari server dilempar sebagai `TripApiException` (punya `code` dan `message`), jadi layar cukup menangkapnya dan menampilkan pesannya.

### Catatan

- Hasil `nearbyDestinations` **tidak membawa harga**. Harga paket ada di hasil pencarian (base_price), harga penginapan dan kendaraan ada di hasil proximity (min_price, base_price).
- `Accommodation` dan `TransportService` bertipe dan mengikuti respons server #21. Untuk penginapan, `unitPrice` dari `minPrice` (tidak bisa ditambah kalau `null`) dan `capacity` dari `roomsAvailable`. Untuk kendaraan, `unitPrice` dari `basePrice`, dan `capacity` dikosongkan karena jumlah kursi hanya info.
- `HttpTripApi` punya `searchBaseUrl` dan `proximityBaseUrl` karena tiap fitur berjalan di server terpisah. Bawaannya semuanya memakai `baseUrl`.
- `demoAllowPastDates` di `cart_screen.dart` bernilai `true` hanya untuk demo. Ubah ke `false` untuk rilis.
- Tanggal yang sudah lewat ditolak, dengan hari ini dihitung dari jam perangkat.
- Jalankan tes: `flutter test` dari folder `apps/mobile`.
