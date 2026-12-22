# Hasil UAT Registrasi Mitra dan Verifikasi KYC — Gabriella

## 1. Identitas pengujian

| Item | Nilai |
|---|---|
| Proyek | NusantaraGo |
| Squad | Squad 2 |
| Issue | #37 — registrasi mitra dan verifikasi KYC |
| Tanggal | 22 Desember 2026 |
| Penanggung jawab laporan | Gabriella |
| Sumber kode | `Squad-2/Sprint-3/admin-partner/` pada working tree lokal |
| Branch saat pemeriksaan | `cllacrcs-patch-1` |
| Pelaksana teknis pada sesi ini | Codex; skenario UI dijalankan melalui browser automation Chrome |

Pengujian memakai kode lokal yang diperiksa pada Tahap 1. Tidak ada file kode aplikasi yang diubah. File ZIP tidak ditemukan di workspace, sehingga sumber yang diuji adalah working tree lokal, bukan salinan ZIP terpisah.

## 2. Tujuan dan ruang lingkup

Memeriksa jalur registrasi mitra dan verifikasi KYC yang tersedia di aplikasi demo: validasi field, upload dokumen, pengajuan, keputusan reviewer, dan tampilan status pemohon. Pemindaian QR dan validasi tiket tidak diuji karena merupakan bagian Lala.

UAT UI dilakukan pada aplikasi Next.js yang aktif di localhost menggunakan Chrome headless dan data/file dummy. Ini merupakan pengujian UI terotomasi, bukan pengujian manual oleh perwakilan pengelola. Tidak ada klaim persetujuan PO.

Pengujian tidak mencakup backend produksi, database produksi, akun/login, otorisasi admin, akses fitur mitra berdasarkan status, data duplikat lintas akun, email, atau nomor telepon. Fitur-fitur tersebut tidak tersedia atau tidak terhubung pada modul demo ini.

## 3. Lingkungan pengujian

| Komponen | Nilai |
|---|---|
| OS/shell | Windows, PowerShell |
| Node.js | v24.18.0 |
| npm | 11.16.0; `package-lock.json` tersedia |
| Aplikasi | Next.js 16.4.6, React 19.3.0, TypeScript |
| Browser | Google Chrome, headless melalui `playwright-core` pada folder tool sementara |
| Environment aplikasi | `KYC_DEMO=true`, `NODE_ENV=development` |
| Penyimpanan uji | `.mock-data/kyc.json` pada salinan aplikasi sementara |

PowerShell memblokir shim `npm.ps1`, sehingga perintah dijalankan lewat `npm.cmd`. Instalasi dan seluruh perintah quality check dijalankan pada salinan aplikasi di folder temp; source aplikasi asli tidak menerima `node_modules`, `.next`, atau data mock.

Percobaan `npm ci` pertama gagal saat mengambil paket dari npm registry dengan `EACCES`. Setelah akses jaringan diperluas untuk perintah di folder temp, `npm ci` berhasil dan memasang 419 paket. Rincian ada di `evidence/registrasi-kyc/log-npm-ci.txt` dan `log-npm-ci-success.txt`.

## 4. Test case UAT

| ID | Tujuan dan prasyarat | Expected result | Actual result | Status | Bukti |
|---|---|---|---|---|---|
| REG-01 | Kirim registrasi Attraction dengan data dummy valid dan dokumen PDF dummy | Pengajuan tersimpan dengan status pending | Wizard menyelesaikan submit; halaman pemohon menampilkan status menunggu pemeriksaan | PASS | `REG-01-registration-form.png`, `KYC-01-valid-document-upload.png`, `KYC-05-submission-pending.png` |
| REG-02 | Coba melanjutkan tanpa memilih jenis mitra dan tanpa nama usaha | Validasi field wajib tampil | Pesan jenis mitra dan nama usaha tampil | PASS | `REG-02-required-field-validation.png` |
| KYC-01 | Unggah PDF dummy untuk KTP dan bukti pengelolaan | Nama dokumen terpilih terlihat | Kedua file tampil pada langkah dokumen | PASS | `KYC-01-valid-document-upload.png` |
| KYC-03 | Unggah file `.exe` dummy sebagai format tak dikenal | Perilaku format tak dikenal diverifikasi terhadap aturan demo | UI menerima file dan submit berhasil; penyimpanan mencatat `application/octet-stream`; endpoint mengembalikan `attachment` | PASS* | `KYC-03-unknown-format-accepted.png`, `log-mock-repository-summary.txt`, `log-unknown-format-serving.txt` |
| KYC-04 | Unggah file PDF dummy berukuran 200 KiB + 1 byte | File ditolak dengan batas ukuran | UI menampilkan “Ukuran file maksimal 200 KB.” dan tidak maju ke konfirmasi | PASS | `KYC-04-oversized-file-rejected.png` |
| KYC-05 | Kirim pengajuan dengan field dan dokumen valid | Status awal pending | Halaman status pemohon menampilkan pengajuan menunggu pemeriksaan | PASS | `KYC-05-submission-pending.png` |
| KYC-06 | Reviewer menyetujui pengajuan pending | Keputusan verified tersimpan | Badge pada detail reviewer berubah menjadi VERIFIED; halaman status pemohon menampilkan pendaftaran disetujui | PASS | `KYC-06-review-approved.png`, `KYC-08-applicant-verified.png` |
| KYC-07 | Reviewer menolak pengajuan dengan alasan dummy | Status rejected dan alasan tersedia | Badge berubah menjadi REJECTED; alasan tersimpan di panel dan tampil kepada pemohon | PASS | `KYC-07-review-rejected.png`, `KYC-09-applicant-rejected.png` |
| KYC-08 | Pemohon membuka halaman status setelah keputusan | Hasil keputusan dapat dilihat pemohon | Status verified dan rejected beserta alasan masing-masing terlihat pada browser pemohon | PASS | `KYC-08-applicant-verified.png`, `KYC-09-applicant-rejected.png` |

\* **Catatan KYC-03:** aplikasi memang menerima format yang tidak dikenali, menyimpannya sebagai `application/octet-stream`, lalu menyajikannya sebagai lampiran unduhan. Ini cocok dengan README demo saat ini, jadi tidak dicatat sebagai bug. Jika aturan PO mengharuskan format tak dikenal ditolak saat upload, perilaku dan ekspektasi ini perlu dikonfirmasi.

Log browser retest berisi 11 pemeriksaan: 11 PASS, 0 FAIL, 0 BLOCKED. Dua pemeriksaan tambahan mengonfirmasi submit format tak dikenal dan pengajuan pending sebelum uji penolakan. `REG-01` juga menyertakan screenshot halaman awal registrasi.

## 5. Quality check otomatis

| Perintah | Hasil aktual | Status |
|---|---|---|
| `npm.cmd ci --no-audit --no-fund` | Berhasil; 419 paket terpasang setelah retry dengan akses jaringan | PASS |
| `npm.cmd test` | 5 test files passed; 37 tests passed | PASS |
| `npm.cmd run typecheck` | `tsc --noEmit` selesai tanpa error | PASS |
| `npm.cmd run lint` | `eslint .` selesai tanpa error | PASS |
| `npm.cmd run build` | Build Next.js selesai dan menghasilkan route aplikasi | PASS |

Keluaran asli tersedia di `evidence/registrasi-kyc/log-npm-test.txt`, `log-npm-typecheck.txt`, `log-npm-lint.txt`, `log-npm-build.txt`, dan log instalasi npm.

## 6. Temuan bug dan penanganan

Tidak ada bug aplikasi yang dapat direproduksi pada skenario yang diuji. Tidak ada perbaikan kode aplikasi dilakukan.

Percobaan pertama browser automation mencatat dua FAIL karena assertion skrip membandingkan badge huruf kapital dengan teks huruf kecil dan mencari alasan penolakan di teks halaman, padahal alasan berada di nilai textarea reviewer. Setelah assertion disesuaikan ke badge dan nilai textarea, retest menghasilkan 11 PASS. Log percobaan awal tetap disimpan sebagai `log-ui-uat-attempt-1.txt`; error pemanggilan awal yang menunjuk path skrip temp yang salah ada di `log-ui-uat-invocation-error.txt`. Keduanya adalah kesalahan harness/pemanggilan, bukan bug aplikasi.

## 7. Keterbatasan dan konfirmasi PO

- Aplikasi menyimpan data ke file JSON lokal, bukan database atau backend produksi.
- Area admin dan aksi reviewer belum memiliki autentikasi/otorisasi. Banner peringatan tampil di halaman admin. Uji ini hanya memakai localhost dan data dummy.
- Cookie `kyc_demo_id` menunjuk pengajuan terakhir pada satu browser; ini bukan identitas akun mitra terautentikasi.
- Tidak ditemukan pemeriksaan hak akses fitur berdasarkan status KYC.
- Pengajuan ulang setelah ditolak belum tersedia.
- Format file tak dikenal diterima sebagai unduhan generik. PO perlu memastikan apakah kebijakan yang diinginkan adalah menerima sebagai lampiran atau menolak saat upload.
- Aturan dokumen untuk Tour Agent, Accommodation, dan Transport serta penanda wajib/opsional masih memerlukan konfirmasi MS/PO menurut `lib/pending-decisions.ts`.
- UI automation berhasil; UAT oleh perwakilan pengelola, persetujuan PO, dan pemeriksaan manual manusia **BELUM DILAKUKAN**.

## 8. Rekap dan kesimpulan

| Jenis pemeriksaan | PASS | FAIL | BLOCKED | NOT RUN |
|---|---:|---:|---:|---:|
| Test suite otomatis aplikasi | 37 | 0 | 0 | 0 |
| Browser UI retest | 11 | 0 | 0 | 0 |
| Test case utama UAT | 9 | 0 | 0 | 0 |
| UAT manusia oleh perwakilan pengelola/PO | 0 | 0 | 0 | 1 |

Registrasi, validasi field, upload, pengajuan, keputusan reviewer, dan tampilan status berhasil pada demo lokal dalam skenario yang dijalankan. Hasil ini tidak membuktikan integrasi produksi, kontrol akses, atau penerimaan bisnis. Issue #37 belum dapat dinyatakan disetujui atau siap ditutup sebelum UAT perwakilan pengelola/PO dilakukan dan kebijakan file serta dokumen dikonfirmasi.

## 9. Bukti

Screenshot dan log aktual tersimpan pada [`evidence/registrasi-kyc/`](evidence/registrasi-kyc/). Screenshot dibuat oleh Chrome dari halaman aplikasi yang aktif. Log berisi keluaran perintah dan pemeriksaan; tidak ada screenshot ilustrasi atau data pribadi asli.
