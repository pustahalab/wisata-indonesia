# Squad 4 – Sprint 3: Kuota Tiket Harian (Issue #14)

**Proyek:** NusantaraGo · **Squad 4:** Transportasi & Akomodasi  
**Issue #14:** Kuota Tiket Harian (WNI/WNA, Weekday/Weekend) · **Acuan:** Materi DSS Pertemuan 12

## 1. Tujuan
1. Menganalisis pola kunjungan WNI dan WNA pada weekday dan weekend.
2. Menghitung Information Gain setiap atribut terhadap `tingkat_kepadatan` (ID3) dan menentukan kandidat akar pohon.
3. Mengelompokkan hari dengan K-Means (uji k = 2 dan k = 3) untuk melihat kluster hari padat dan sepi.
4. Menyusun 3 temuan dari hasil analisis.

## 2. Deskripsi dataset
Dataset berupa data simulasi (dummy) yang dibuat realistis, bukan data kunjungan aktual. Isinya 120 hari berurutan (1 Juni – 28 September 2026) untuk satu objek wisata, 1 baris = 1 hari. Kunjungan dibatasi kuota, sehingga `total_kunjungan` ≤ `kuota_harian`.

### Kamus kolom
| Atribut | Tipe | Keterangan |
|---|---|---|
| `tanggal` | tanggal (YYYY-MM-DD) | Tanggal kunjungan |
| `hari` | teks | Senin … Minggu |
| `kategori_hari` | teks | `Weekday` (Senin–Jumat) atau `Weekend` (Sabtu–Minggu) |
| `kunjungan_wni` | bilangan bulat | Jumlah pengunjung WNI |
| `kunjungan_wna` | bilangan bulat | Jumlah pengunjung WNA |
| `total_kunjungan` | bilangan bulat | `kunjungan_wni + kunjungan_wna` |
| `kuota_harian` | bilangan bulat | Jumlah tiket maksimal pada hari itu |
| `rasio_kunjungan` | desimal | `total_kunjungan / kuota_harian` (1,0 = 100%) |
| `tingkat_kepadatan` | teks | `Sepi`, `Sedang`, atau `Padat` |

**Aturan tingkat kepadatan:** Sepi jika rasio < 50%; Sedang jika 50% sampai < 80%; Padat jika ≥ 80%.

## 3. Preprocessing
| Pemeriksaan | Ditemukan | Tindakan | Alasan |
|---|---|---|---|
| Nilai kosong | 0 | Tidak ada yang diisi atau dihapus | Data lengkap |
| Baris/tanggal duplikat | 0 | Diperiksa, hapus jika ada | Satu hari hanya muncul sekali |
| Tipe data | 1 (`tanggal`) | `tanggal` → datetime; kolom hitungan → integer; rasio → desimal | Agar dapat dihitung dan diurutkan |
| Konsistensi nilai | 0 masalah | Kolom turunan dihitung ulang dari kolom asalnya | Memastikan total, rasio, dan kepadatan benar |

Karena tidak ada masalah yang ditemukan, `dataset_clean.csv` berisi nilai yang sama dengan `dataset_raw.csv`.

## 4. Entropy dan Information Gain (ID3)
- Target: `tingkat_kepadatan` (3 kelas). Entropy: `Entropy(S) = − Σ pᵢ log₂ pᵢ`. Gain: `Gain(S,A) = Entropy(S) − Σ (|Sᵥ|/|S|) · Entropy(Sᵥ)`.
- Prediktor: `kategori_hari`, `hari`, `kategori_proporsi_wni`, `kategori_proporsi_wna`. Proporsi dibagi 3 kelompok (Rendah/Sedang/Tinggi) dengan persentil 33,3 dan 66,7.
- `rasio_kunjungan`, `total_kunjungan`, dan `kuota_harian` tidak dipakai sebagai prediktor karena membentuk target secara langsung (data leakage).
- Entropy(S) = 1,5154 bit.

| Peringkat | Atribut | Information Gain |
|---|---|---|
| 1 | `hari` (kandidat akar pohon) | 0,1671 |
| 2 | `kategori_proporsi_wni` | 0,1127 |
| 3 | `kategori_proporsi_wna` | 0,1127 |
| 4 | `kategori_hari` | 0,0349 |

## 5. K-Means dan Elbow Method
- Atribut: `kunjungan_wni`, `kunjungan_wna`, `kuota_harian`, `rasio_kunjungan`, distandardisasi (z-score) terlebih dahulu.
- K-Means dengan inisialisasi k-means++, diuji k = 2 dan k = 3.
- Elbow Method: penurunan inertia 42,4% (k=1→2), 30,8% (k=2→3), lalu hanya 19,6% (k=3→4). k = 3 dipilih karena penurunan melambat setelah k = 3 dan memberi kelompok tengah.

| Kluster | Jumlah hari | Rata-rata WNI | Rata-rata WNA | Rata-rata total | Rata-rata kuota | Rata-rata rasio | Weekend |
|---|---|---|---|---|---|---|---|
| Sepi | 57 | 108 | 50 | 158 | 335 | 48% | 4% |
| Sedang | 32 | 292 | 75 | 367 | 544 | 68% | 100% |
| Ramai | 31 | 192 | 72 | 264 | 310 | 85% | 0% |

`cluster_id` diurutkan dari rata-rata `rasio_kunjungan`: 0 = Sepi, 1 = Sedang, 2 = Ramai. Nama kluster ditentukan dari rata-rata rasio itu.

## 6. Tiga temuan utama
1. **Pola WNI/WNA:** WNI naik dari 137 (weekday) ke 284 per hari (weekend), 2,07×, sedangkan WNA dari 58 ke 73 (1,26×). Porsi WNA turun dari 29,7% ke 20,5%. Weekend tidak selalu ramai: 14,7% weekend Sepi, dan hari Padat 26,5% dari weekend vs 20,9% dari weekday.
2. **Information Gain tertinggi:** `hari` (0,1671 bit, 11,0% dari entropy), jadi kandidat akar pohon. Nilainya rendah, sehingga pengaruh atribut ini terhadap kepadatan tidak kuat. Jumat paling sering Padat (41,2% harinya), Selasa paling jarang (0%).
3. **Kluster hari:** kluster Sedang berisi 32 dari 34 hari weekend dengan volume terbesar (367/hari) tetapi kuota juga terbesar (544). Kluster Ramai berisi 31 hari weekday dengan kuota kecil (310) dan rasio tertinggi (85%). Kluster Sepi berisi 57 hari (rasio 48%).

## 7. Cara menjalankan notebook
1. Pasang library: `pip install -r requirements.txt`
2. Jalankan `jupyter notebook` dari folder ini, lalu buka `sprint3_analysis.ipynb`.
3. Pilih **Kernel → Restart & Run All**. Notebook membaca `dataset_raw.csv` dan menulis hasilnya di folder yang sama.

## 8. Daftar file
| File | Isi |
|---|---|
| `dataset_raw.csv` | Dataset mentah (120 baris) |
| `dataset_clean.csv` | Dataset hasil preprocessing |
| `sprint3_analysis.ipynb` | Seluruh proses analisis |
| `information_gain.csv` | Entropy dan Information Gain per atribut |
| `clustering.csv` | Kluster setiap hari (k = 3) |
| `clustering_summary.csv` | Ringkasan karakteristik kluster |
| `requirements.txt` | Daftar library |
