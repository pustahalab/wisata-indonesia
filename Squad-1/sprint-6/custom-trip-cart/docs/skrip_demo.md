# Skrip demo PO: Custom Trip Builder (15 Des 2026)

## Persiapan (sebelum demo)

1. Branch `main` terbaru: `git pull upstream main`.
2. Dari `apps/mobile`: `flutter pub get`, `flutter analyze`, `flutter test`. Semuanya harus bersih.
3. Jalankan aplikasi di perangkat atau emulator: `flutter run` (untuk Windows, nyalakan Developer Mode dulu).
4. Mode data: tiruan (`MockTripApi` dan `MockDestinationSearch`, sudah dipakai di `main.dart`), bentuknya mengikuti respons API asli. Server proximity (#21) sudah ada di `main` tetapi belum disambungkan ke aplikasi, dan pemesanan belum punya endpoint.
5. Keranjang kosong sebelum mulai (hapus data aplikasi atau tekan kosongkan).

## Skenario

| No  | Langkah                                                                             | Yang ditunjukkan                                        |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Buka tab Telusur                                                                    | Daftar destinasi dengan rating dan paket                |
| 2   | Ketik "prambanan" di kolom cari                                                     | Hasil tersaring                                         |
| 3   | Tekan tombol keranjang di satu destinasi, pilih tanggal                             | Tiket masuk keranjang (SnackBar)                        |
| 4   | Ketuk kartu destinasi, buka tab Penginapan, tambahkan satu                          | Jarak, harga, kapasitas; item bertipe penginapan        |
| 5   | Buka tab Kendaraan, tambahkan satu                                                  | Item bertipe transportasi                               |
| 6   | Kembali, buka tab Keranjang                                                         | Tiga item dikelompokkan per jenis, total harga dan unit |
| 7   | Ubah jumlah satu item                                                               | Subtotal dan total ikut berubah                         |
| 8   | Ubah tanggal satu item                                                              | Tanggal berubah                                         |
| 9   | Tekan + pada penginapan sampai melebihi 4 kamar (percobaan ke-4 dari jumlah awal 1) | Ditolak dengan pesan kapasitas                          |
| 10  | Ubah tanggal item ke tanggal yang sudah lewat                                       | Ditolak dengan pesan error                              |
| 11  | Hapus satu item                                                                     | Total berkurang                                         |
| 12  | Tutup lalu buka lagi aplikasi                                                       | Keranjang masih ada (tersimpan lokal)                   |
| 13  | Tekan Checkout, lalu Pesan sekarang                                                 | Ringkasan item dan total, kode booking `NGO-MOCK-0001`  |
| 14  | (Opsional) Ketik "error" di kolom cari                                              | Keadaan error dan tombol Coba lagi                      |

## Hal yang perlu disampaikan ke PO

- Pencarian destinasi di layar telusur memakai data tiruan (`MockDestinationSearch`).
- Harga tiket destinasi memakai angka tetap Rp 25.000 karena hasil pencarian tidak membawa harga tiket.
- Penginapan, kendaraan, dan pemesanan memakai data tiruan. Server proximity (#21) sudah tersedia, tetapi penyambungannya ke aplikasi belum dikerjakan.
- Subtotal belum menghitung jumlah malam (penginapan) atau hari (kendaraan).
- Pemesanan belum benar-benar tersimpan di server.
- Langkah 10 (tanggal yang sudah lewat) hanya bisa dicoba karena `demoAllowPastDates = true` di `cart_screen.dart`. Nilainya harus diubah ke `false` untuk rilis.

## Rencana cadangan

- Server tidak dipakai di demo ini (semua data tiruan), jadi tidak ada risiko server tidak terjangkau.
- Kalau aplikasi gagal jalan, tunjukkan hasil `flutter test` dan rekaman layar yang sudah disiapkan.
