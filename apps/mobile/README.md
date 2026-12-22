# NusantaraGo Mobile App (Flutter)

Aplikasi mobile lintas platform (iOS & Android) untuk wisatawan dan aplikasi pemindai tiket mitra.
Dikelola bersama oleh Squad 1, Squad 2, Squad 3, dan Squad 4.

## Setup (Squad 1, Issue #26)

Prasyarat Flutter SDK versi stabil. Cek instalasi dengan `flutter --version`.

Dari folder utama repo, jalankan:

```powershell
cd apps/mobile
flutter pub get
flutter analyze
flutter test
```

Untuk menjalankan demo di Chrome dari `apps/mobile`:

```powershell
flutter run -d chrome
```

Secara default, `ApiConfig` menggunakan klien dengan data demo. Klien HTTP tersedia untuk destinasi terdekat, pencarian, serta penginapan dan kendaraan di sekitar destinasi (proximity). Pemesanan masih berupa simulasi.

## Panduan pemakaian untuk layar (Issue #26)

### Struktur

| Berkas                                                  | Fungsi                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `lib/domain/models/cart_item.dart`                      | Model satu baris keranjang untuk destinasi, penginapan, atau transportasi             |
| `lib/ui/features/cart/view_models/cart_controller.dart` | Logika keranjang, validasi, perhitungan harga, dan penyimpanan lokal                  |
| `lib/domain/models/nearby_destination.dart`             | Model hasil pencarian destinasi terdekat                                              |
| `lib/domain/models/proximity.dart`                      | Model penginapan, transportasi, dan hasil proximity                                   |
| `lib/domain/models/destination_search.dart`             | Model hasil pencarian destinasi dan paket                                             |
| `lib/domain/models/json_helpers.dart`                   | Fungsi pembantu pembacaan JSON                                                        |
| `lib/data/api_config.dart`                              | Konfigurasi mode demo atau HTTP dan alamat server                                     |
| `lib/data/repositories/trip_api.dart`                   | Antarmuka API dan `TripApiException`                                                  |
| `lib/data/repositories/mock_trip_api.dart`              | Klien dengan data demo                                                                |
| `lib/data/repositories/http_trip_api.dart`              | Klien HTTP untuk layanan backend                                                      |
| `lib/ui/features/trip/`                                 | Layar Telusur, penginapan dan kendaraan terdekat, serta antarmuka pencarian           |
| `lib/ui/features/cart/views/`                           | Layar keranjang dan checkout, serta fungsi tambah ke keranjang                        |
| `lib/main.dart`                                         | Inisialisasi aplikasi dan penyambungan klien API, pencarian, serta keranjang ke layar |
| `test/`                                                 | Unit test keranjang dan API, serta widget test layar                                  |

### Keranjang (`CartController`)

`CartController` adalah `ChangeNotifier`. Panggil `load()` saat inisialisasi agar isi keranjang yang tersimpan ikut terbaca.

| Kebutuhan layar                          | Fungsi atau properti                                                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Muat keranjang tersimpan                 | `await load()`                                                                                                             |
| Tambah item                              | `await add(item)`. Item dengan `key` yang sama digabung jika periode atau durasinya cocok dan jumlahnya memenuhi validasi. |
| Ubah jumlah                              | `await updateQuantity(key, jumlah)`. Jumlah ≤ 0 menghapus item.                                                            |
| Ubah tanggal                             | `await updateDate(key, tanggal)`. Tanggal yang sudah lewat ditolak.                                                        |
| Hapus item                               | `await remove(key)`                                                                                                        |
| Kosongkan keranjang                      | `await clear()`                                                                                                            |
| Tampilkan daftar item                    | `items`                                                                                                                    |
| Cek apakah keranjang kosong              | `isEmpty`                                                                                                                  |
| Tampilkan jumlah unit                    | `totalQuantity`                                                                                                            |
| Tampilkan subtotal satu item             | `subtotalOf(item)`. Hasilnya `null` jika harga belum tersedia.                                                             |
| Tampilkan subtotal per jenis             | `groupTotal(type)`                                                                                                         |
| Tampilkan total harga dalam Rupiah       | `totalPrice`                                                                                                               |
| Cek apakah ada harga yang belum tersedia | `hasUnpricedItems`                                                                                                         |

`add`, `updateQuantity`, dan `updateDate` mengembalikan `null` jika berhasil. Jika validasi gagal, fungsi mengembalikan pesan yang bisa ditampilkan melalui `SnackBar`.

`CartItem` menyimpan jenis item, jumlah, harga satuan (`unitPrice`), dan satuan harga (`priceUnit`). Untuk penginapan, `startDate` dan `endDate` adalah tanggal masuk dan keluar. Untuk kendaraan yang disewa per hari atau per jam, `duration` menyimpan lama sewa.

| Satuan harga          | Perhitungan subtotal                            |
| --------------------- | ----------------------------------------------- |
| `PriceUnit.perTicket` | Harga tiket × jumlah tiket                      |
| `PriceUnit.perNight`  | Harga per malam × jumlah kamar × jumlah malam   |
| `PriceUnit.perDay`    | Harga per hari × jumlah kendaraan × jumlah hari |
| `PriceUnit.perHour`   | Harga per jam × jumlah kendaraan × jumlah jam   |
| `PriceUnit.perTrip`   | Harga per perjalanan × jumlah kendaraan         |

`unitPrice: null` berarti harga belum tersedia. Item tersebut tetap tampil di keranjang dan dikecualikan dari total harga. Gunakan `hasUnpricedItems` untuk menampilkan catatan bahwa total belum mencakup semua item. `unitPrice: 0` berarti item gratis.

Contoh menambahkan dua kamar untuk tiga malam:

```dart
final cart = CartController();
await cart.load();

final now = DateTime.now();
final checkIn = DateTime(now.year, now.month, now.day + 1);
final checkOut = DateTime(checkIn.year, checkIn.month, checkIn.day + 3);

final error = await cart.add(CartItem(
  id: 'stay-1',
  type: CartItemType.accommodation,
  name: 'Homestay contoh',
  unitPrice: 250000,
  priceUnit: PriceUnit.perNight,
  quantity: 2,
  capacity: 4,
  startDate: checkIn,
  endDate: checkOut,
));

if (error != null) {
  // Tampilkan pesan ke pengguna.
}

// ListenableBuilder memperbarui tampilan saat keranjang berubah.
ListenableBuilder(
  listenable: cart,
  builder: (context, _) => Text('Total: ${cart.totalPrice}'),
);
```

Subtotal contoh tersebut adalah Rp1.500.000 untuk dua kamar selama tiga malam.

### API (`TripApi`)

Aplikasi memilih klien melalui `ApiConfig.create()`. Untuk menjalankan klien HTTP, nyalakan server yang dibutuhkan, lalu jalankan dari `apps/mobile`:

```powershell
flutter run -d chrome --dart-define=USE_MOCK=false
```

Host bawaan adalah `localhost`. Untuk emulator Android, gunakan:

```powershell
flutter run --dart-define=USE_MOCK=false --dart-define=API_HOST=10.0.2.2
```

Untuk perangkat fisik, isi `API_HOST` dengan alamat IP komputer yang menjalankan server di jaringan yang sama. Port bawaan di `ApiConfig` adalah `3000` untuk nearby, `3100` untuk pencarian, dan `3200` untuk proximity.

| Fungsi                                                                        | Dukungan                                                                                         |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `nearbyDestinations(lat, lng, {radiusM, limit})`                              | Data demo dan klien HTTP untuk `/api/v1/destinations/nearby`                                     |
| `searchDestinations(query, {page, limit, onlyWithPackages})`                  | Data demo dan klien HTTP untuk `/api/v1/destinations/search`. Hasil dapat memuat paket dan skor. |
| `proximity(idOrSlug, {radiusM, limit, type, accommodationType, vehicleType})` | Data demo dan klien HTTP sesuai kontrak server Issue #21 di `Squad-1/sprint-5/proximity`         |
| `createBooking(items)`                                                        | Simulasi pemesanan dengan kode `NGO-MOCK-0001`                                                   |

`USE_MOCK=false` memilih klien HTTP untuk pemanggilan melalui `TripApi`. Sumber data layar Telusur mengikuti implementasi `DestinationSearch` yang dipasang di `lib/main.dart`. Cek konfigurasi tersebut saat menguji pencarian dengan backend.

Kesalahan dari server diteruskan sebagai `TripApiException` yang memiliki `code` dan `message`. Layar dapat menangkapnya dan menampilkan pesan ke pengguna.

### Catatan

- Hasil `nearbyDestinations` tidak membawa harga. Harga paket berasal dari `base_price` di hasil pencarian. Harga penginapan dan kendaraan berasal dari `min_price` dan `base_price` di hasil proximity.
- Untuk penginapan, layar memakai `minPrice` sebagai harga per malam dan `roomsAvailable` sebagai kapasitas. Untuk kendaraan, layar memakai `basePrice` dan satuan harga dari data kendaraan. Jumlah kursi ditampilkan sebagai informasi.
- `HttpTripApi` menerima alamat pencarian dan proximity terpisah melalui `searchBaseUrl` dan `proximityBaseUrl`. Jika alamat tersebut tidak diisi, klien memakai `baseUrl`.
- Validasi tanggal menggunakan tanggal perangkat. Tanggal yang sudah lewat ditolak.
- Jalankan `flutter test` dari folder `apps/mobile` untuk memeriksa unit test dan widget test.

## Peta offline (Sprint 7, Squad 1)

Sisi aplikasi dari fitur "Unduh peta offline". Server-nya ada di `Squad-1/sprint-7/offline-map` (port 3300). Tab baru **Peta offline** di navigasi bawah.

Alur pengguna:

1. Daftar wilayah dimuat dari server. Setiap wilayah punya tombol **Unduh peta Kab. X**.
2. Sebelum mengunduh, aplikasi menampilkan jumlah potongan peta dan perkiraan ukuran (dari manifest), jadi pengguna bisa memilih.
3. Tile diunduh dan disimpan di HP, lengkap dengan pin destinasi. Ada progres dan tombol **Batal**.
4. **Buka peta** membaca tile dari penyimpanan HP tanpa memanggil internet. Daftar paket yang sudah diunduh tetap tampil walaupun server tidak terjangkau.
5. Kalau destinasi di wilayah itu berubah di server, paket ditandai dan muncul tombol **Perbarui**. **Hapus** membuang paket dari HP.

| Berkas | Fungsi |
| --- | --- |
| `lib/domain/models/offline_map.dart` | Model wilayah, manifest, pin, dan paket yang tersimpan |
| `lib/domain/offline/tile_math.dart` | Hitungan tile (sama dengan `tile-math.js` di server) |
| `lib/data/repositories/offline_map_api.dart`, `http_offline_map_api.dart`, `mock_offline_map_api.dart` | Antarmuka API, klien HTTP, dan data demo |
| `lib/data/repositories/tile_fetchers.dart` | Pengambil tile lewat internet dan versi demo |
| `lib/data/offline/tile_downloader.dart` | Unduh paralel (4 sekaligus), ulangi 2 kali bila gagal, lewati tile yang sudah ada, bisa dibatalkan |
| `lib/data/offline/offline_store.dart`, `file_offline_store.dart`, `offline_store_io.dart`, `offline_store_stub.dart` | Penyimpanan paket: berkas di HP, memori di web dan mode demo |
| `lib/ui/features/offline_map/view_models/offline_map_controller.dart` | Logika unduh, batal, hapus, dan status paket |
| `lib/ui/features/offline_map/views/` | Layar daftar paket dan layar peta |
| `test/offline_*_test.dart` | Test hitungan tile, penyimpanan, pengunduh, controller, dan layar |

Beberapa hal yang perlu diketahui:

- Ringkasan paket baru ditulis setelah **semua** tile berhasil. Unduhan yang gagal atau dibatalkan tidak dianggap paket, tapi tile yang sudah masuk dipakai lagi saat diunduh ulang.
- Server di `ApiConfig` port 3300 (`offlineMapPort`). Mode demo (`USE_MOCK=true`, bawaan) memakai data tiruan dan penyimpanan memori. Untuk server asli: `flutter run --dart-define=USE_MOCK=false` dan isi `TILE_URL_TEMPLATE` server dengan server tile milik proyek, bukan server publik OpenStreetMap.
- Dependensi baru: `path_provider`. Jalankan `flutter pub get` setelah menarik perubahan ini.
- Izin `INTERNET` ditambahkan ke `AndroidManifest.xml` utama (sebelumnya hanya ada di debug dan profile).
- Layar peta menggambar semua tile satu level zoom sekaligus. Zoom awal dipilih supaya jumlahnya maksimal 120 tile. Wilayah dengan ribuan tile di zoom tinggi masih perlu tampilan yang hanya merender area yang terlihat.

