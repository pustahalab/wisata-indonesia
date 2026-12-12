**Sprint 6 · Squad 1 · Issue #26: Antarmuka Custom Trip Builder (Multi-Item Cart di Flutter)**

Kode ada di `apps/mobile/` (Linda: logika dan data, Oda: tampilan). Dokumentasi: `Squad-1/sprint-6/custom-trip-cart/`.

**Logika dan data** (Linda)

- Proyek Flutter `nusantarago_mobile` dengan struktur yang sama dengan proyek Squad 3 (`domain`, `data`, `ui/features/.../view_models`).
- `CartItem`: destinasi, transportasi, atau penginapan, dengan `quantity`, `date`, dan `capacity` (dua yang terakhir opsional).
- `CartController`: tambah item, ubah jumlah, ubah tanggal, hapus, kosongkan, total harga dan total unit, tersimpan di perangkat. Jumlah melebihi kapasitas dan tanggal yang sudah lewat ditolak dengan pesan error.
- `TripApi`: `nearbyDestinations` memanggil `/api/v1/destinations/nearby` (Sprint 2), `searchDestinations` memanggil `/api/v1/destinations/search` (Sprint 4), dan `proximity` memanggil `/api/v1/destinations/{id|slug}/proximity` (#21). Klien `proximity` mengikuti kontrak dan contoh respons server #21 (`Squad-1/sprint-5/proximity`, sudah di `main`), tetapi aplikasi belum disambungkan ke server dan masih memakai `MockTripApi`. `createBooking` masih tiruan karena belum ada endpoint.
- Tes: `apps/mobile/test/` (22 unit test, bersama 9 widget test dari Oda, `flutter test` menunjukkan N tes lulus), dan `flutter analyze` tanpa isu.

**Tampilan** (Oda)

- Layar telusur destinasi: kolom pencarian, hasil (nama, rating, paket), tombol tambah tiket ke keranjang, keadaan loading, kosong, dan error.
- Penginapan dan kendaraan terdekat dari destinasi yang dipilih: jarak, harga, kapasitas, tombol tambah (tanggal dipilih saat menambah).
- Keranjang: item dikelompokkan per jenis, ubah jumlah dan tanggal, hapus, ringkasan total, pesan peringatan dari validasi controller.
- Ringkasan checkout dengan tombol pesan yang memanggil `createBooking`, lalu keranjang dikosongkan.
- Navigasi bawah (Telusur, Keranjang), tema Material 3, widget test di `apps/mobile/test/trip_screens_test.dart`.
- Pencarian di layar telusur masih memakai `MockDestinationSearch`. `TripApi.searchDestinations` sudah tersedia, tetapi belum disambungkan ke layar telusur.

**Belum selesai**

- Server proximity (#21) sudah ada di `main`, tetapi aplikasi belum disambungkan ke server (masih `MockTripApi`), jadi penginapan dan kendaraan terdekat memakai data tiruan. Klien sudah mengikuti kontrak dan cocok dengan respons server.
- Pemetaan penginapan, kendaraan, dan paket ke `CartItem` menunggu kesepakatan dengan Oda (jumlah malam dan satuan harga per hari atau per perjalanan belum dihitung).
- Hasil destinasi terdekat tidak membawa harga, jadi harga item perlu diambil dari sumber lain.

Cara menjalankan dan memakai: `apps/mobile/README.md`.
