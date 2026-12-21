# Issue #27 · Laporan pengujian inventory

Pengujian dimulai dari commit `1170102` pada branch `codex/s2-s6-inventory-hardening`. Lingkungan uji menggunakan Windows, Node.js 24.18.0, npm 11.16.0, TypeScript 5.9.3, pg dan @types/pg 8.23.1, NestJS 11.2.14 serta PostgreSQL 16.16 sementara di localhost.

| Pemeriksaan | Hasil akhir |
| --- | --- |
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | Instalasi terpisah dari lockfile berhasil, 40 package |
| `npm run typecheck` | Lulus tanpa diagnostik |
| `npm run build` | Lulus. JS dan deklarasi tersedia di `dist/index` dan `dist/inventory/inventory.module` |
| `npm run test:unit` | 31 lulus, termasuk dua tes modul NestJS |
| `npm run test:integration` | 13 lulus, PostgreSQL nyata |
| `npm test` | **44 lulus, 0 gagal, 0 dilewati** |
| `npm pack` dan instalasi tarball pada host sementara | Impor JavaScript, tipe TypeScript, alias provider dan identitas kelas HttpException berhasil diperiksa |

Hasil gabungan mencakup kedua kelompok di atas. Saat pengujian pertama, satu tes status transaksi mengamati SQLSTATE `25P02`. Driver dapat menolak kueri sebelum pesan `ReadyForQuery` memperbarui status. Tes sekarang menunggu status `E` dengan batas waktu, memeriksa penolakan eksplisit dan memastikan pemanggil masih menguasai rollback. Tes unit memeriksa bahwa SQLSTATE asli tetap diteruskan.

## Cakupan

[Unit test](../test/inventory-validation.test.js) menggunakan client tiruan untuk memeriksa urutan kueri, parameter, ketiadaan kontrol transaksi, penerusan SQLSTATE, tiket aktif dan kategori hari, kekurangan kuota, kamar per malam, tanggal keluar eksklusif, sewa harian, skema kendaraan, sumber stok belum terverifikasi, input salah, UUID duplikat, periode tumpang tindih, kegagalan sebagian keranjang dan transaksi tidak aktif.

[Tes integrasi](../test/inventory-postgres.test.js) memakai dua koneksi pg nyata. Tiap tes memakai skema uji unik dengan subset kolom PostgreSQL Squad 3 dan ekstensi Issue #28. Data serta skema uji dihapus saat tes berakhir. Server sementara dihentikan setelah pengujian.

| Skenario PostgreSQL | Bukti yang diperiksa |
| --- | --- |
| Status transaksi | Transaksi dengan status E serta REPEATABLE READ ditolak. Pemanggil tetap dapat melakukan rollback. |
| Jenis, UUID dan tanggal | Tiket dan kamar dengan UUID sama serta dua kamar dengan tanggal berbeda dihitung terpisah pada skema dasar tanpa stok kendaraan. |
| Status dan masa berlaku | Hold unpaid aktif serta paid, confirmed dan completed mengurangi stok. Unpaid kedaluwarsa, cancelled dan refunded diabaikan. Autocommit ditolak. |
| Batas tanggal | Setelah satu hold gabungan, tiket hari berikutnya serta periode baru yang dimulai tepat di akhir penginapan dan sewa masih tersedia. |
| Periode beririsan | Tiga kamar dikurangi satu booking paid dan mengabaikan hold kedaluwarsa. Permintaan harian 1, 2, 1 lolos. Permintaan tiga kamar pada tanggal irisan ditolak dengan sisa dua. Stok master tetap tiga. |
| ID properti | UUID penginapan yang ada ditolak bila dipakai sebagai room_id. |
| Satuan kendaraan | Token nonaktif, tarif harian tidak tersedia, per_route tanpa satuan eksplisit, per_hour, per_trip dan NULL ditolak. Satuan per_day eksplisit diterima. |
| Rollback pemanggil | Satu booking dan lima detail terlihat di transaksi pertama. Setelah rollback, koneksi kedua melihat nol booking dan nol detail, kemudian bisa mengambil seluruh stok. |
| Tanpa kolom Issue #28 | Tanpa available_units, is_active atau keduanya, layanan berkapasitas 12 penumpang tetap menghasilkan TRANSPORT_STOCK_UNAVAILABLE meski flag uji aktif. |
| Tiket READ COMMITTED | Peminta kedua menunggu lalu menerima INSUFFICIENT_INVENTORY setelah commit pertama. |
| Tiket SERIALIZABLE | Transaksi kedua gagal dengan 40001. Transaksi baru melihat kuota habis. |
| Kamar READ COMMITTED | Periode yang beririsan satu malam gagal setelah pemegang lock commit. |
| Kendaraan READ COMMITTED | Sewa yang beririsan satu hari gagal setelah pemegang lock commit. |

Keempat uji konkurensi memeriksa `pg_blocking_pids` sebelum commit untuk membuktikan bahwa koneksi kedua menunggu koneksi pertama. Jumlah tersimpan setelah konflik sama dengan permintaan pertama. Angka kendaraan berasal dari fixture uji terisolasi. Tidak ada verifikasi armada fisik atau perubahan konfigurasi produksi.

## Verifikasi konsumsi package

- [Tes modul](../test/inventory-module.test.js) memuat package melalui `main` dan memakai Nest TestingModule untuk memeriksa ekspor keempat provider, alias service, transport default nonaktif dan penolakan saat flag aktif tanpa data unit.
- Pada salinan checkout `9f88bbf`, tarball `nusantarago-squad2-inventory-0.1.0.tgz` dipasang bersama dependensi host. Build host dan kompilasi consumer TypeScript berhasil. `npm ls @nestjs/common pg` menunjukkan deduplikasi. Konsumen berhasil mengimpor tipe serta me-resolve service yang sama melalui `CheckoutModule.register()`. Kesalahan inventory dikenali sebagai HttpException oleh host.
- **Checkout end-to-end masih tertunda.** Pengujian impor menggunakan provider pool uji dan tidak memanggil reserve, Redis nyata atau endpoint pembayaran. Penyesuaian port camelCase, pemeriksaan hasil dan detail harian masih diperlukan di [sisi checkout](INTEGRATION_NOTES.md).

## Menjalankan ulang

Dari root repositori, gunakan PowerShell dengan database PostgreSQL khusus tes yang mengizinkan pembuatan skema. Isi `INVENTORY_TEST_DATABASE_URL` melalui konfigurasi lokal. Tes tidak menggunakan `DATABASE_URL`.

```powershell
Set-Location 'Squad-2/Sprint-6/production-api'
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:unit
npm.cmd run test:integration
npm.cmd test
```

Tanpa `INVENTORY_TEST_DATABASE_URL`, 13 tes PostgreSQL ditandai dilewati. Setiap script tes menjalankan build sebelum node:test membaca JavaScript dari dist.
