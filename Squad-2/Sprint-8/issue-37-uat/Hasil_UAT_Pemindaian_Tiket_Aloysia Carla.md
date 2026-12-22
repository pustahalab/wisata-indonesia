# Hasil UAT Pemindaian Tiket QR — Issue #37

| Identitas | Keterangan |
|---|---|
| Proyek | NusantaraGo |
| Squad | 2 — Modul Mitra & E-Ticketing |
| Penanggung jawab | Lala (Aloysia Carla Putri Haryadi) |
| Tanggal pengujian | 22 Desember 2026 |
| Issue | [#37 — Pelaksanaan UAT Modul Mitra & Validasi Tiket](https://github.com/pustahalab/wisata-indonesia/issues/37) |
| Ruang lingkup | Pengujian teknis QR dan validasi tiket; dokumentasi bug dan bukti pengujian |
| Status | **PARTIALLY VERIFIED — T1–T4 lulus di kamera virtual; UAT operator nyata dan retest sesudah perbaikan belum selesai** |

## 1. Tujuan dan batasan

Issue #37 meminta pengujian registrasi, verifikasi KYC, serta pemindaian tiket oleh perwakilan pengelola, dan tidak ada cacat kritis sebelum rilis. Lala menangani pemindaian tiket; Iyel menangani registrasi/KYC. T1–T4 adalah matriks operasional tim, bukan penomoran acceptance criteria resmi. Dokumen ini bukan persetujuan UAT pengguna dan tidak menggantikan hasil UAT Iyel.

Revisi ini melanjutkan pengujian awal dengan mengunduh ulang source branch main, menjalankan suite Squad 5 dan harness HTTP, serta membuat pengujian optik QR menggunakan kamera virtual Chromium. Enam screenshot merupakan tangkapan layar aktual harness yang dijalankan, bukan mockup atau hasil pengguna nyata. Tidak ada perubahan pada source aplikasi Squad 5 atau data produksi.

## 2. Source yang diperiksa

- Repository: [pustahalab/wisata-indonesia](https://github.com/pustahalab/wisata-indonesia), branch main, unduhan GitHub Code > Download ZIP, 22 Desember 2026.
- SHA-256 arsip: `c4da79894582469c205c7d8ee574112dc287098f2492fb4d1ac467b1c3df739b`. Arsip tidak menyertakan metadata Git, sehingga hash arsip menjadi identitas snapshot yang diuji; bukan jaminan kesesuaian deployment.
- Implementasi tiket terkait [Issue #15 — Squad 5](https://github.com/pustahalab/wisata-indonesia/issues/15) ditemukan pada `Squad-5/sprint-3/services/api-core/`.
- Seluruh file asli package dibandingkan byte-per-byte dengan arsip setelah tes; source aplikasi tetap sama. Dibanding snapshot sebelumnya, yang berubah adalah file suite tiket; controller masih sama.
- Pencarian nama file dan isi source di main tidak menemukan UI kamera scanner yang dapat dijalankan. Ini bukan bukti bahwa UI tidak tersedia di branch atau deployment lain.
- Bukti hash, perbandingan, dan cakupan pencarian: [source-verification.txt](evidence/pemindaian-tiket/source-verification.txt).

| File relatif package | Bukti implementasi |
|---|---|
| `src/app.js:6–14` | Express dan mount rute tiket. |
| `src/routes/ticket.routes.js:14–18` | Pembuatan QR dan scan. |
| `src/controllers/ticket.controller.js:11–44` | Token dan gambar QR. |
| `src/controllers/ticket.controller.js:47–138` | Validasi format, HMAC, tiket, destinasi, USED dan tanggal lampau. |
| `src/utils/hmac.util.js:22–59` | Pembuatan/verifikasi HMAC. |
| `src/data/tickets.mock.js:6–62` | Array fixture tiket lokal. |
| `src/test/ticket-qr.test.js:230–248` | Suite melaporkan jumlah tes tetapi tidak menetapkan exit gagal saat skenario gagal. |

## 3. Metodologi pengujian

1. Jalankan suite asli latest main tanpa penyesuaian fixture.
2. Ulangi dengan penyesuaian tanggal TKT-001 hanya di RAM karena fixture asli bertanggal 1 Desember 2026.
3. Uji HTTP terhadap Express asli dengan harness independen; cek HTTP status, kode, success, serta perubahan state.
4. Buat PNG QR menggunakan generator asli API; untuk T2 ubah payload token uji tanpa memperbarui signature, kemudian encode menjadi gambar. Ubah PNG menjadi video Y4M menggunakan FFmpeg, masukkan sebagai kamera virtual Chromium.
5. Browser membaca aliran video melalui getUserMedia, menyalin frame ke canvas, mendekode QR menggunakan jsQR, membandingkan SHA-256 teks hasil decode terhadap token uji, lalu mengirim teks hasil decode ke endpoint asli `POST /api/v1/tickets/scan`. Cocokkan respons dan state awal/akhir dengan ekspektasi. Tangkap screenshot setelah hasil muncul.

Lingkungan: Node.js v24.24.0, npm 11.21.3, Chromium 158.0.8127.0, jsQR 1.4.0, Python Playwright, FFmpeg 7.1.6, loopback Express, fixture in-memory. Seluruh tiket hanya data uji; secret dibuat acak untuk sesi lokal. Tanggal mengikuti UTC untuk menyesuaikan implementasi backend. T1 dan T4 memakai token yang sama dalam satu proses server. Kamera virtual tidak menguji kualitas kamera fisik, pencahayaan, permission pada perangkat nyata, UI produksi, otorisasi produksi, atau database produksi.

## 4. Hasil utama T1–T4

| ID | Skenario | Expected | Actual (kamera virtual → API) | Hasil teknis | UAT operator |
|---|---|---|---|---|---|
| T1 | QR valid, tanggal hari ini, gerbang sesuai | 200 ACCESS_GRANTED; ACTIVE → USED | 200 ACCESS_GRANTED; ACTIVE → USED | PASS | BLOCKED |
| T2 | QR dengan payload yang dimodifikasi tanpa signature baru | 403 TAMPERED_QR; ACTIVE tetap ACTIVE | 403 TAMPERED_QR; ACTIVE → ACTIVE | PASS | BLOCKED |
| T3 | QR tiket kedaluwarsa | 410 EXPIRED; state EXPIRED | 410 EXPIRED; Aktif → EXPIRED | PASS | BLOCKED |
| T4 | QR T1 dipindai lagi | 409 Already_Used; state tetap USED | 409 Already_Used; USED → USED | PASS | BLOCKED |

**Hasil teknis: 4/4 skenario utama lulus.** Semua hasil decode cocok dengan hash token yang diharapkan.

Bukti tangkapan layar aktual:
- [T1 — QR valid](evidence/pemindaian-tiket/T1-virtual-camera.png)
- [T2 — QR tidak sah](evidence/pemindaian-tiket/T2-virtual-camera.png)
- [T3 — QR kedaluwarsa](evidence/pemindaian-tiket/T3-virtual-camera.png)
- [T4 — QR sudah digunakan](evidence/pemindaian-tiket/T4-virtual-camera.png)

Data terstruktur hasil pengujian: [qr-camera-output.json](evidence/pemindaian-tiket/qr-camera-output.json). Screenshot menampilkan frame kamera virtual, respons aktual API, state sebelum/sesudah, dan PASS/FAIL. QR di dalam bukti berasal dari fixture/secret sesi pengujian lokal, bukan tiket aktif nyata.

## 5. Pengujian tambahan dan bug

| Pemeriksaan independen API | Hasil aktual | Status |
|---|---|---|
| Fixture tanggal asli TKT-001 | 410 EXPIRED | PASS |
| QR malformed | 400 INVALID_QR_FORMAT | PASS |
| QR dengan signature tidak valid | 403 TAMPERED_QR | PASS |
| ID tiket tidak ditemukan (signature test valid) | 404 Not_Found | PASS |
| Gerbang salah | 400 WRONG_DESTINATION | PASS |
| Fixture sudah USED | 409 Already_Used | PASS |
| Scan simultan pada satu proses Express | Satu 200 dan satu 409 | PASS terbatas; bukan concurrency DB |
| Tiket tanggal mendatang | 200 ACCESS_GRANTED; USED | FAIL |
| Tiket CANCELLED | 200 ACCESS_GRANTED; USED | FAIL |

Total harness HTTP: **10 PASS, 2 FAIL**, termasuk T1–T4 (beberapa variasi saling beririsan dengan tabel). Health check HTTP 200 dicatat terpisah. [Output lengkap](evidence/pemindaian-tiket/qr-api-output.txt).

Total kamera virtual: **4 PASS, 2 FAIL, 0 ERROR**, enam QR berhasil didekode. Dua temuan berikut berhasil direproduksi kembali pada source main terbaru menggunakan dua metode.

### BUG-LALA-01 — Tiket tanggal mendatang dapat diterima

- Severity usulan: High, bergantung aturan masa berlaku yang dikonfirmasi PO.
- Reproduksi: fixture ACTIVE dengan visitDate esok hari, buat QR, pindai pada gerbang yang sesuai.
- Expected: bila tiket spesifik tanggal kunjungan, penolakan 4xx dan state tetap ACTIVE.
- Actual: HTTP 200 ACCESS_GRANTED, ACTIVE → USED.
- Dugaan penyebab: `ticket.controller.js:113–124` menolak tanggal lampau, tidak menolak tanggal mendatang.
- Bukti: [screenshot](evidence/pemindaian-tiket/BUG01-virtual-camera.png); BUG01 pada JSON, BUG-FUTURE-DATE pada log HTTP.
- Status: **OPEN / REPRODUCED** pada main terbaru; perlu konfirmasi business rule, perbaikan jika sesuai, dan retest pascaperbaikan.

### BUG-LALA-02 — Tiket dibatalkan dapat diterima

- Severity usulan: High, berpotensi Critical bila terjadi di deployment; perlu triase PO.
- Reproduksi: fixture sintetis CANCELLED pada hari ini, buat QR, pindai pada gerbang sesuai.
- Expected: ditolak 4xx dan state tetap CANCELLED.
- Actual: HTTP 200 ACCESS_GRANTED, CANCELLED → USED.
- Dugaan penyebab: `ticket.controller.js:102–124` memeriksa USED dan tanggal lampau tanpa membatasi status sah untuk akses.
- Bukti: [screenshot](evidence/pemindaian-tiket/BUG02-virtual-camera.png); BUG02 pada JSON, BUG-CANCELLED pada log HTTP.
- Status: **OPEN / REPRODUCED** pada main terbaru. Eksistensi alur pembatalan di produksi tidak terverifikasi; bukan klaim bug produksi sudah terjadi.

### BUG-LALA-03 — Suite test dapat memberi exit 0 ketika tes gagal

- Severity usulan: Medium (risiko CI salah menyatakan tes lulus).
- Reproduksi: jalankan npm test pada source main tanpa perubahan pada 22 Desember 2026.
- Expected: exit nonzero bila skenario gagal.
- Actual: 4/6 lulus, tes valid dan scan ulang gagal karena fixture tanggal lampau, tetapi proses keluar 0.
- Bukti: [log suite asli dan run dengan fixture disesuaikan](evidence/pemindaian-tiket/squad5-main-suite-output.txt); `ticket-qr.test.js:230–248`.
- Rekomendasi: perbarui tanggal fixture test secara dinamis; gunakan assertion/exit code gagal saat hasil tidak sesuai.
- Status: **OPEN**. Run dengan penyesuaian di RAM mendapat 6/6; bukan perbaikan source atau bukti CI telah sehat.

## 6. Rekam hasil dan reproduksi

| Perintah/pemeriksaan aktual | Hasil |
|---|---|
| `npm ci --offline` | ENOTCACHED; instalasi offline tidak tersedia. |
| `npm ci --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=8000` | 98 paket terpasang. |
| `npm test` | 4 PASS, 2 FAIL; exit 0. |
| `node -e "require('./src/data/tickets.mock').find(t=>t.ticketId==='TKT-001').visitDate=new Date().toISOString().slice(0,10);require('./src/test/ticket-qr.test.js')"` | 6 PASS, 0 FAIL; exit 0. Penyesuaian RAM saja. |
| Harness HTTP `qr-api-audit.cjs` | 10 PASS, 2 FAIL, exit 1. |
| Harness kamera virtual `run-camera-tests.py` | 4 PASS, 2 FAIL, 0 ERROR, exit 1; 6 screenshot. |
| Perbandingan byte file asli package setelah tes | Semua identik dengan arsip. |

Dari root repository, setelah folder evidence disalin (contoh Bash):

```bash
API="Squad-5/sprint-3/services/api-core"
EVID="Squad-2/Sprint-8/issue-37-uat/evidence/pemindaian-tiket"
npm --prefix "$API" ci --ignore-scripts --no-audit --no-fund
npm --prefix "$API" test
node "$EVID/qr-api-audit.cjs" "$API"

# Jalankan terpisah: FFmpeg harus tersedia di PATH.
# Instal dependency harness di folder temporer, bukan package aplikasi.
TMP_TEST="$(mktemp -d)"
npm --prefix "$TMP_TEST" install --no-audit --no-fund jsqr@1.4.0
python -m pip install playwright
python -m playwright install chromium
python "$EVID/run-camera-tests.py" "$API" \
  "$TMP_TEST/node_modules/jsqr/dist/jsQR.js" "$TMP_TEST/new-evidence"
# Jika memakai executable Chromium sendiri, tambahkan --chromium /path/to/chromium
```

Script dan log:
- [Harness HTTP](evidence/pemindaian-tiket/qr-api-audit.cjs).
- [Wrapper kamera dan decoder](evidence/pemindaian-tiket/qr-camera-harness.cjs).
- [Runner kamera Playwright](evidence/pemindaian-tiket/run-camera-tests.py).
- [Hasil HTTP](evidence/pemindaian-tiket/qr-api-output.txt).
- [Hasil kamera](evidence/pemindaian-tiket/qr-camera-output.json).
- [Suite Squad 5](evidence/pemindaian-tiket/squad5-main-suite-output.txt) — prefix token dan nama mock disunting dari log untuk menghindari paparan.
- [Verifikasi sumber](evidence/pemindaian-tiket/source-verification.txt).

Harness test-only tidak boleh dipakai sebagai UI aplikasi produksi. Hasil tes bertanggal tetap dapat berubah bila dijalankan pada hari lain; tinjau fixture dan API jika source berubah. Runner menulis hasil di direktori output terpisah agar screenshot lama tidak tertimpa ketika reproduksi.

## 7. Status integrasi dan acceptance

| Persyaratan | Status | Bukti/kekurangan |
|---|---|---|
| T1–T4 validasi QR | PASS (teknis) | QR image → video virtual → decode → API lokal; empat skenario berhasil. |
| Screenshot pengujian teknis | TERSEDIA | 6 tangkapan layar aktual harness. |
| Screenshot real user / kamera fisik pada aplikasi scanner | NOT VERIFIED / BLOCKED | UI scanner tidak ditemukan di main; tidak ada sesi perangkat/operator nyata. |
| Penggunaan akun petugas dan otorisasi gate | NOT VERIFIED | API lokal menerima T1 tanpa credential; middleware produksi belum diperiksa end-to-end. |
| Hasil bug dan reproduksi pada source terbaru | TERSEDIA | Dua bug validasi direproduksi dan satu masalah false-green suite. |
| Retest sesudah perbaikan | BLOCKED | Tidak ada bukti perbaikan dari pemilik modul. Reproduksi bukan retest pascaperbaikan. |
| Persistensi, PostgreSQL concurrency/rollback, event scan otoritatif | NOT VERIFIED | Uji single process dengan array mock bukan bukti database. |
| Bebas cacat kritis / persetujuan operator dan PO | NOT VERIFIED | Triase dan acceptance belum dilakukan; tidak boleh close Issue #37 hanya berdasarkan hasil ini. |
| KYC end-to-end | Di luar kontribusi Lala | Tanggung jawab Iyel; gabungkan bukti secara terpisah. |
| P15: SUS 3 pengguna nyata, DQ, effectiveness/efficiency, laporan 8–12 halaman, demo, handover | Deliverable squad; NOT VERIFIED di paket Lala | Tidak ada hasil pengguna, skor DQ atau acceptance yang dibuat-buat. |

Acuan: [Issue #37](https://github.com/pustahalab/wisata-indonesia/issues/37), [P15](https://dennyjcs.com/dss/pertemuan-15.html), [Brief Capstone](https://dennyjcs.com/dss/project.html). Folder dipertahankan sesuai pembagian sebelumnya, `Squad-2/Sprint-8/issue-37-uat/`; milestone GitHub yang sebelumnya diperiksa menunjukkan Sprint 6 meskipun judul Issue #37 menyebut Sprint 8. Konfirmasi lokasi dengan PO bila perlu.

## 8. Tindak lanjut sebelum close

1. Pemilik Issue #15/Squad 5: berikan akses UI scanner aktual, akun operator, tiket test, lingkungan integrasi; konfirmasi aturan tanggal/status dan triase tiga temuan.
2. Perbaiki temuan yang dikonfirmasi, lalu ulangi T1–T4 dan BUG01–BUG03 pada source setelah perbaikan. Simpan hasil aktual dan commit perbaikan sebagai referensi.
3. Perwakilan pengelola melakukan scan dengan kamera fisik melalui UI aplikasi. Catat peserta (ID anonim bila perlu), tanggal, perangkat, hasil nyata, screenshot dan status kelulusan. Jangan memasukkan QR/token nyata aktif atau informasi pribadi.
4. Verifikasi state/event scan pada database integrasi, otorisasi petugas, duplicate lintas instance, dan rollback.
5. Gabungkan dokumentasi Iyel serta evaluasi P15 di tingkat squad. PO meninjau bug dan hasil pengguna sebelum menyetujui penutupan.

**Kesimpulan:** Dokumentasi dan bukti teknis bagian Lala siap dimasukkan ke GitHub. Empat skenario inti lulus pada kamera virtual, tetapi dua kegagalan validasi dan satu kegagalan pelaporan suite masih terbuka. Issue #37 belum fully compliant atau layak ditutup tanpa bukti pengguna nyata dan retest atas perbaikan. Tidak ada klaim bahwa kamera fisik, UI scanner asli, atau integrasi produksi telah berhasil.
