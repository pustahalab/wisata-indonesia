# Laporan Audit Performa Aplikasi Flutter (Sprint 8, #36)

## Tujuan
Memeriksa apakah konten layar utama aplikasi tampil dalam waktu kurang dari 2000 ms.

## Metode
- Perangkat: emulator Android "Small_Phone" (x86_64), bukan HP fisik
- Mode: flutter run --profile, USE_MOCK=false, PERF=true
- Server: tiga backend Squad 1 dan PostgreSQL lokal di laptop yang sama
- Alat ukur: lib/ui/core/perf_log.dart (stopwatch sampai frame berikutnya selesai)
- Telusur dan Keranjang: 5 kali buka ulang aplikasi (adb force-stop lalu start)
- Terdekat: 2 kali per tab, destinasi Tugu Yogyakarta, dibuka manual

## Hasil (ms)
| Ukuran | Hasil tiap pengukuran | Median | Target < 2000 |
|---|---|---|---|
| Telusur | 620, 677, 580, 589, 704 | 620 | Lolos |
| API pencarian | 569, 627, 537, 539, 664 | 569 | - |
| Keranjang (muat data) | 335, 401, 338, 403, 864 | 401 | Lolos |
| Terdekat: Penginapan | 566, 560 | 563 | Lolos |
| API penginapan | 545, 540 | 542,5 | - |
| Terdekat: Kendaraan | 544, 554 | 549 | Lolos |
| API kendaraan | 528, 525 | 526,5 | - |

## Temuan
- Semua pengukuran di bawah 2000 ms. Nilai tertinggi 864 ms (Keranjang, run ke-5).
- Waktu terbesar di Telusur dan Terdekat adalah menunggu API. Selisih waktu layar dan API hanya sekitar 15-51 ms.
- Pencarian lanjutan dalam sesi yang sama tercatat 23-66 ms pada tiga kali pengukuran (satu lainnya 543 ms), sedangkan permintaan pertama 537-664 ms. Penyebabnya belum diselidiki.

## Perubahan
Hanya menambah alat ukur, yang mati kecuali aplikasi dijalankan dengan --dart-define=PERF=true. Tidak ada optimasi karena target sudah terpenuhi, sehingga tidak ada tabel "sesudah".

## Pengujian
flutter test: 53 tes lulus.

## Batasan
- Diukur di emulator, bukan HP fisik.
- Data demo kecil dan server lokal, tanpa latensi jaringan nyata.
- Waktu dihitung sejak data diminta, tidak termasuk waktu start aplikasi.
- Jumlah pengukuran Terdekat hanya 2 kali.
- Ini bukan metrik LCP versi browser. Sisi web tidak diukur.

## Rekomendasi
- Ukur ulang di HP fisik dan dengan data lebih banyak.
- Selidiki waktu permintaan pertama ke API.
