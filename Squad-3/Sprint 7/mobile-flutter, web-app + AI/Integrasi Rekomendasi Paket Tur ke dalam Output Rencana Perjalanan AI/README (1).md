# NusantaraGo - Squad 3 - Sprint 7 (Issue #33)

**Modul:** Integrasi Rekomendasi Paket Tur ke dalam Output Rencana Perjalanan AI  
**Kontributor:** Vicentius Elang Krisnanto (202404560025) & Bintang Neera  
**User Story:** Wisatawan dapat langsung mengaitkan jadwal perjalanan hasil AI dengan paket tur SPK yang relevan, lalu memesan dalam 1 klik.

---

## Cara Penggunaan Singkat

### 1. Web App (`web-app/`, port `3007`)
Jalankan server lokal (tanpa dependensi npm tambahan):
```powershell
cd "Squad-3/Sprint 7/mobile-flutter, web-app + AI/web-app"
node server.js
```
Buka **`http://127.0.0.1:3007/`** di browser.

> **Mode Gemini Live (opsional):** Isi `GEMINI_API_KEY` sebelum menjalankan `node server.js`:
> ```powershell
> $env:GEMINI_API_KEY="YOUR_GEMINI_KEY"
> node server.js
> ```
> Jika `GEMINI_API_KEY` kosong atau jaringan gagal, sistem otomatis memakai mode fallback lokal berbasis ranking SPK (SAW & TOPSIS).

**Alur pemakaian Web App:**
1. **Halaman Rekomendasi (`index.html`):** Pilih destinasi, prioritas SPK (`Seimbang`, `Hemat Biaya`, `Paling Dekat`, `Nyaman & Favorit`), durasi, jumlah peserta, dan radius jarak.
2. Tekan **`Susun Jadwal AI`** untuk membuka halaman `Jadwal AI` (`builder.html`) dengan jadwal yang otomatis dibuat.
3. **Halaman Jadwal AI (`builder.html`):**
   - Pilih chip gaya perjalanan (`Foto Sunrise`, `Santai Keluarga`, `Kuliner Lokal`, `Hemat`) atau ketik manual, lalu tekan **`Buat Rencana Perjalanan AI`**.
   - Lihat ringkasan alasan paket #1, 3 kartu paket tur tertaut lengkap dengan skor kecocokan (`#1 > #2 > #3`), dan jadwal harian.
   - Tekan **`Terapkan`** jika ingin meninjau di formulir, atau tekan **`Pesan 1 Klik`** untuk langsung membuat pesanan berkode `NG-AI-YYYYMMDD-XXX`.
   - Buka tombol **`Asisten SPK`** untuk mengubah bobot 5 kriteria dan memeriksa matriks SAW/TOPSIS serta Spearman rho.
4. **Menu Riwayat:** Cek pesanan **`1-Klik AI`** beserta kode bookingnya. Jika dihapus, tekan **`Urungkan`** untuk memulihkan pesanan dengan kode booking yang sama.
5. **Halaman Inventori (`mitra.html`):** Pantau KPI (`Penginapan Aktif`, `Armada Aktif`, `Jadwal AI Dibuat`, `Pesanan 1-Klik AI`), ubah stok atau tarif, tambah komponen baru, atau tekan **`Reset`** untuk kembali ke data awal.

---

### 2. Aplikasi Android Flutter (`mobile-flutter/`)
1. Buka folder **`Squad-3/Sprint 7/mobile-flutter, web-app + AI/mobile-flutter/`** di **Android Studio**.
2. Jalankan `flutter pub get` di terminal Android Studio.
3. Pilih emulator Android (mis. `NusantaraGo Phone x64`) lalu tekan **Run**.

**Alur pemakaian Aplikasi Android:**
1. **Tab `Rekomendasi`:** Atur destinasi, profil SPK, durasi, peserta, dan radius. Tekan ikon bintang di kanan atas (`Susun Jadwal AI`) untuk langsung melompat ke tab AI, atau tekan **`Detail`** / **`Simpan`** pada kartu.
2. **Tab `Jadwal AI`:** Pilih gaya perjalanan, tekan **`Buat Rencana Perjalanan AI`**, tinjau kartu paket tertaut dan jadwal harian, lalu tekan **`Pesan 1 Klik`** (atau **`Detail Paket`**).
3. **Riwayat (ikon nota/bookmark di AppBar):** Lihat pesanan berlabel **`1-Klik AI · NG-AI-...`**. Penghapusan dapat dibatalkan dengan tombol **`Urungkan`**.
4. **Tab `Inventori`:** Ubah status aktif/nonaktif, tarif, stok kamar/armada, tambah opsi baru, atau tekan **`Reset Data`**.

---

### 3. Database PostgreSQL + PostGIS (`sql/integrasi_paket_ai.sql`)
1. Pastikan skema dasar `Squad-3/Sprint 1/SQL/nusantarago_sprint1.sql` sudah dijalankan.
2. Impor file SQL Sprint 7 (non-destruktif dan idempoten):
   ```bash
   psql -U postgres -d nusantarago -f "Squad-3/Sprint 7/mobile-flutter, web-app + AI/sql/integrasi_paket_ai.sql"
   ```
3. Cek hasil cepat dengan query berikut:
   ```sql
   SELECT itinerary_title, destination_name, accommodation_name,
          model_name, match_score_pct, final_total
   FROM v_ai_itinerary_one_click_packages;
   ```

---

## Ringkasan Isi Folder & Perbaikan dari PR #134

- **`sql/integrasi_paket_ai.sql`:** Skema tunggal `ai_itinerary_plans` (JSONB + GIN index), `ai_itinerary_package_links`, `ai_one_click_bookings`, view `v_ai_itinerary_one_click_packages`, dan seed data idempoten.
- **`web-app/` (port `3007`):** Melengkapi endpoint Gemini AI + fallback lokal Bintang dengan fungsi `setAiLoading()`, tata letak 2 kolom `.booking-grid` yang rapi, alur **Pesan 1 Klik** (`POST /api/ai-one-click-booking`), pemulihan kode booking asli pada Undo, perbaikan path `PUT /api/inventory/...`, dan perbaikan responsif mobile `mitra.html`.
- **`mobile-flutter/` (`id.nusantarago.nusantarago_ai_packages`):** Memperbaiki error compile (`List>` dan scope method di `CustomTripViewModel`), menambahkan `AiItineraryUseCase` dan tab **`Jadwal AI`**, serta menjaga keseragaman desain dengan Sprint 5 dan Sprint 6.

## Verifikasi Otomatis

- **Web App:** `cd web-app && node --test test/ai_itinerary.test.js`
- **Flutter:** `cd mobile-flutter && flutter analyze` (belum ada folder `test`)
