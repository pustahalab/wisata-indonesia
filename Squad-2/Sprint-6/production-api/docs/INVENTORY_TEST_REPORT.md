# Issue #27 · Laporan pengujian inventory

Audit 21 Desember 2026 pada branch `cllacrcs-patch-1` dimulai dari commit `a7d5934`. Lingkungan uji menggunakan Windows, Node.js 24.18.0, npm 11.16.0, TypeScript 5.9.3, pg dan @types/pg 8.23.1, NestJS common 11.2.14 serta PostgreSQL 16.16 sementara di localhost.

| Pemeriksaan | Hasil aktual |
| --- | --- |
| `npm.cmd run typecheck` | Lulus tanpa diagnostik |
| `npm.cmd run build` | Lulus, hasil di dist |
| `npm.cmd test` sebelum perubahan | 22 lulus, 0 gagal, 0 dilewati. Termasuk 15 unit dan 7 integrasi |
| Unit inventory setelah perbaikan | 19 lulus |
| Integrasi PostgreSQL inventory setelah perbaikan | 11 lulus |
| `npm.cmd test` setelah perbaikan | **30 lulus, 0 gagal, 0 dilewati** |

Dua regresi direproduksi sebelum perbaikan. Request harian bisa lolos ketika server menyatakan layanan per perjalanan. Nilai unit negatif menghasilkan `INVENTORY_DATA_UNAVAILABLE` alih-alih `TRANSPORT_STOCK_UNAVAILABLE`. Kedua tes kini lulus. Tambahan unit test lain mencakup akhir pekan, tahun kabisat dan skema yang bertentangan.

## Cakupan

[Unit test](../test/inventory-validation.test.js) menggunakan client tiruan untuk memeriksa urutan kueri, parameter, ketiadaan kontrol transaksi, penerusan SQLSTATE, tiket aktif dan kategori hari, kekurangan kuota, kamar per malam, tanggal keluar eksklusif, sewa harian, skema kendaraan, sumber stok belum terverifikasi, input salah, UUID duplikat, periode tumpang tindih, kegagalan sebagian keranjang dan transaksi tidak aktif.

[Tes integrasi](../test/inventory-postgres.test.js) memakai dua koneksi pg nyata. Tiap tes memakai skema uji unik dengan subset kolom PostgreSQL Squad 3 dan ekstensi Issue #28. Data serta skema uji dihapus saat tes berakhir. Server sementara dihentikan setelah pengujian.

| Skenario PostgreSQL | Bukti yang diperiksa |
| --- | --- |
| Status dan masa berlaku | Hold unpaid aktif serta paid, confirmed dan completed mengurangi stok. Unpaid kedaluwarsa, cancelled dan refunded diabaikan. Autocommit ditolak. |
| Batas tanggal | Setelah satu hold gabungan, tiket hari berikutnya serta periode baru yang dimulai tepat di akhir penginapan dan sewa masih tersedia. |
| Periode beririsan | Tiga kamar dikurangi satu booking paid dan mengabaikan hold kedaluwarsa. Permintaan harian 1, 2, 1 lolos. Permintaan tiga kamar pada tanggal irisan ditolak dengan sisa dua. Stok master tetap tiga. |
| ID properti | UUID penginapan yang ada ditolak bila dipakai sebagai room_id. |
| Satuan kendaraan | Token nonaktif, tarif harian tidak tersedia, per_route tanpa satuan eksplisit, per_hour, per_trip dan NULL ditolak. Satuan per_day eksplisit diterima. |
| Rollback pemanggil | Satu booking dan lima detail terlihat di transaksi pertama. Setelah rollback, koneksi kedua melihat nol booking dan nol detail, kemudian bisa mengambil seluruh stok. |
| Tanpa kolom Issue #28 | Layanan berkapasitas 12 penumpang tetap menghasilkan TRANSPORT_STOCK_UNAVAILABLE. |
| Tiket READ COMMITTED | Peminta kedua menunggu lalu menerima INSUFFICIENT_INVENTORY setelah commit pertama. |
| Tiket SERIALIZABLE | Transaksi kedua gagal dengan 40001. Transaksi baru melihat kuota habis. |
| Kamar READ COMMITTED | Periode yang beririsan satu malam gagal setelah pemegang lock commit. |
| Kendaraan READ COMMITTED | Sewa yang beririsan satu hari gagal setelah pemegang lock commit. |

Keempat uji konkurensi memeriksa `pg_blocking_pids` sebelum commit untuk membuktikan bahwa koneksi kedua menunggu koneksi pertama. Jumlah tersimpan setelah konflik sama dengan permintaan pertama. Angka kendaraan berasal dari fixture uji terisolasi. Tidak ada verifikasi armada fisik atau perubahan konfigurasi produksi.

## Pemeriksaan terpisah terhadap checkout Edward

Pemeriksaan dilakukan pada salinan sementara kode `8a0da1f` dan skema PostgreSQL khusus tes dengan kolom yang dibutuhkan checkout. Hasil berikut tidak termasuk dalam 30 tes inventory.

- Typecheck dan build checkout lulus. Enam tes unit dan satu tes penyimpanan PostgreSQL milik Edward lulus dengan inventory dan lock tiruan.
- Modul NestJS uji berhasil menyuntikkan service nyata melalui `INVENTORY_VALIDATION` dengan `useExisting`. Flag verifikasi transport tetap nonaktif. Dua instalasi `@nestjs/common` yang terpisah gagal mengenali kelas `HttpException` satu sama lain.
- Saat CheckoutService asli memanggil service inventory asli dengan DTO tiket lama, permintaan ditolak dengan `INVALID_INVENTORY_ITEM`. Tidak ada booking tersisa dan adapter lock tiruan menerima permintaan pelepasan lock.

**Integrasi checkout positif masih tertunda.** Edward perlu menyesuaikan DTO, port, pemeriksaan hasil dan penulisan detail harian sesuai [catatan integrasi](INTEGRATION_NOTES.md). Belum ada uji sukses checkout lintas layanan, Redis nyata, endpoint HTTP, skema deployment lengkap atau jalur reservasi Sprint 4.

## Menjalankan ulang

Dari root repositori, gunakan PowerShell dengan database PostgreSQL khusus tes yang mengizinkan pembuatan skema. Isi `INVENTORY_TEST_DATABASE_URL` melalui konfigurasi lokal. Tes tidak menggunakan `DATABASE_URL`.

```powershell
Set-Location 'Squad-2/Sprint-6/production-api'
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
```

Tanpa `INVENTORY_TEST_DATABASE_URL`, sebelas tes PostgreSQL ditandai dilewati. Jalankan build ulang setelah perubahan TypeScript karena node:test membaca JavaScript dari dist.
