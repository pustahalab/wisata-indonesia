# Squad 4 – Sprint 3: Kuota Tiket Harian (Issue #14)

**Proyek:** NusantaraGo (aplikasi direktori pariwisata) · **Squad 4:** Transportasi & Akomodasi  
**Tugas:** Issue #14 – Kuota Tiket Harian (WNI/WNA, Weekday/Weekend)  
**Acuan metode:** Materi DSS Pertemuan 12 (KDD, Entropy & Information Gain/ID3, K-Means, Elbow Method)

## 1. Tujuan
1. Menganalisis pola kunjungan wisatawan **WNI** dan **WNA** pada **weekday** dan **weekend**.
2. Mengelompokkan hari berdasarkan tingkat kunjungan (hari ramai dan sepi).
3. Memberi dasar **rekomendasi kuota tiket harian** untuk objek wisata di NusantaraGo.

## 2. Deskripsi dataset

> ⚠️ **DATA SIMULASI, BUKAN DATA KUNJUNGAN AKTUAL.** Data kunjungan asli belum tersedia di repositori, jadi dataset dibangkitkan secara acak (seed tetap `2026`) agar realistis dan konsisten. Semua angka dalam README dan notebook hanya menggambarkan data simulasi, bukan kondisi nyata objek wisata mana pun.

- 1 objek wisata representatif, **120 hari berurutan** (1 Juni – 28 September 2026), 1 baris = 1 hari.
- WNI lebih banyak daripada WNA; weekend umumnya lebih ramai, tetapi sebagian weekend sengaja dibuat sepi dan sebagian weekday dibuat ramai.
- Kuota harian bervariasi (kelipatan 50): weekday 250–400, weekend 450–650.
- Jika permintaan melebihi kuota, kunjungan dibatasi sebesar kuota (tiket habis), sehingga `total_kunjungan` ≤ `kuota_harian`.
- Kode pembangkit data ada di bagian **Lampiran** notebook.

### Data dictionary
| Atribut | Tipe | Keterangan |
|---|---|---|
| `tanggal` | tanggal (YYYY-MM-DD) | Tanggal kunjungan |
| `hari` | teks | Senin … Minggu |
| `kategori_hari` | teks | `Weekday` (Senin–Jumat) atau `Weekend` (Sabtu–Minggu) |
| `kunjungan_wni` | bilangan bulat | Jumlah pengunjung WNI pada hari itu |
| `kunjungan_wna` | bilangan bulat | Jumlah pengunjung WNA pada hari itu |
| `total_kunjungan` | bilangan bulat | `kunjungan_wni + kunjungan_wna` |
| `kuota_harian` | bilangan bulat | Jumlah tiket maksimal pada hari itu |
| `rasio_kunjungan` | desimal (4 angka) | `total_kunjungan / kuota_harian` (1,0 = 100%) |
| `tingkat_kepadatan` | teks | `Sepi`, `Sedang`, atau `Padat` (aturan di bawah) |

### Aturan tingkat kepadatan
| Kategori | Aturan rasio kunjungan |
|---|---|
| Sepi | < 50% |
| Sedang | 50% sampai < 80% |
| Padat | ≥ 80% |

## 3. Tahapan preprocessing
Pemeriksaan dilakukan di notebook bagian 5:
1. **Nilai kosong:** 0 nilai kosong pada semua kolom.
2. **Duplikat:** 0 baris duplikat dan 0 tanggal ganda.
3. **Tipe data:** `tanggal` → tanggal; kolom hitungan → bilangan bulat; `rasio_kunjungan` → desimal; teks dirapikan (spasi dan huruf).
4. **Konsistensi nilai** (11 pemeriksaan): `hari` sesuai tanggal, `kategori_hari` sesuai hari, tidak ada nilai negatif, `total_kunjungan` = WNI + WNA, `rasio_kunjungan` = total / kuota, `tingkat_kepadatan` sesuai aturan, total ≤ kuota, tanggal berurutan tanpa celah.
5. **Hasil:** semua pemeriksaan bernilai 0 masalah, sehingga tidak ada nilai yang diubah dan `dataset_clean.csv` isinya sama dengan `dataset_raw.csv`. Ini wajar karena data simulasi dibangkitkan dengan aturan yang konsisten; pipeline tetap menghitung ulang kolom turunan agar siap dipakai untuk data asli yang mungkin kotor.

## 4. Metode Entropy dan Information Gain (ID3)
- **Target:** `tingkat_kepadatan` (3 kelas).
- **Entropy (multikelas):** `Entropy(S) = − Σ pᵢ log₂ pᵢ`, dengan pᵢ proporsi tiap kelas.
- **Information Gain:** `Gain(S,A) = Entropy(S) − Σ (|Sᵥ|/|S|) · Entropy(Sᵥ)`.
- **Prediktor:** `kategori_hari`, `hari`, `kategori_proporsi_wni`, `kategori_proporsi_wna`. Proporsi = jumlah WNI (atau WNA) / total, dibagi 3 kelompok (Rendah/Sedang/Tinggi) dengan persentil 33,3 dan 66,7.
- **Data leakage:** `rasio_kunjungan`, `total_kunjungan`, dan `kuota_harian` **tidak dipakai sebagai prediktor** karena membentuk target secara langsung. Gain-nya tetap dihitung hanya sebagai demonstrasi (ditandai pada `information_gain.csv`). Karena proporsi WNI + WNA = 100%, Gain kedua atribut proporsi sama.

**Hasil (data simulasi):** Entropy(S) = 1,5154 bit.

| Peringkat | Atribut | Information Gain |
|---|---|---|
| 1 | `hari` | 0,1671 |
| 2 | `kategori_proporsi_wni` | 0,1127 |
| 3 | `kategori_proporsi_wna` | 0,1127 |
| 4 | `kategori_hari` | 0,0349 |

## 5. Metode K-Means dan Elbow Method
- **Atribut:** `kunjungan_wni`, `kunjungan_wna`, `kuota_harian`, `rasio_kunjungan`.
- **Normalisasi:** standardisasi z-score (`StandardScaler`) sebelum K-Means.
- **K-Means:** inisialisasi k-means++, `n_init=10`, `random_state=42`; diuji k = 2, 3, 4.
- **Elbow Method:** inertia dihitung untuk k = 1–8 dan digambar. Penurunan inertia melambat setelah k = 3 (± 31% menjadi ± 20%), sehingga **k = 3** dipilih; k = 2 disimpan sebagai pembanding.
- **Nama cluster** ditentukan dari rata-rata `rasio_kunjungan` tiap cluster, bukan dari nomor cluster.

| Cluster | Jumlah hari | Rata-rata WNI | Rata-rata WNA | Rata-rata total | Rata-rata kuota | Rata-rata rasio | Weekend |
|---|---|---|---|---|---|---|---|
| Sepi | 57 | 108 | 50 | 158 | 335 | 48% | 4% |
| Sedang | 32 | 292 | 75 | 367 | 544 | 68% | 100% |
| Ramai | 31 | 192 | 72 | 264 | 310 | 85% | 0% |

## 6. Tiga temuan utama (data simulasi)
1. **WNI jauh lebih dipengaruhi weekend daripada WNA.** Rata-rata WNI naik dari 137 (weekday) ke 284 per hari (weekend), 2,07×. WNA naik dari 58 ke 73 (1,26×). Porsi WNA turun dari 29,7% ke 20,5%. Weekend tidak selalu ramai: 14,7% weekend berstatus Sepi, dan hari Padat hanya 26,5% dari weekend (20,9% dari weekday).
2. **Information Gain tertinggi adalah `hari` (0,1671 bit, 11,0% dari entropy)**, disusul proporsi WNI/WNA (0,1127) dan `kategori_hari` (0,0349). Semua nilainya rendah, jadi jenis hari dan komposisi pengunjung hanya menjelaskan sebagian kecil kepadatan. `hari` punya 7 kategori sehingga Gain-nya cenderung terdorong naik. Jumat memiliki persentase hari Padat tertinggi (41,2%), Selasa terendah (0%).
3. **K-Means (k = 3) membentuk tiga kelompok hari.** Cluster "Sedang" berisi 32 dari 34 hari weekend dengan volume terbesar (367/hari) tetapi kuota juga terbesar (544), sehingga rasio hanya 68%. Cluster "Ramai" berisi 31 hari weekday dengan kuota kecil (310) dan rasio tertinggi (85%). Cluster "Sepi" berisi 57 hari (rasio 48%). Jadi "ramai" menurut rasio belum tentu "banyak pengunjung".

**Rekomendasi kuota awal** (rumus: persentil ke-90 total kunjungan ÷ 0,80, dibulatkan ke atas kelipatan 50): Selasa 300; Senin, Rabu, Kamis, Jumat 400; Sabtu dan Minggu 600. Tabel lengkap beserta pembagian WNI/WNA ada di notebook bagian 13. Kuota adalah batas atas, bukan target kunjungan, dan hasil ini harus divalidasi dengan data nyata.

## 7. Cara menjalankan notebook
1. Pastikan Python 3.9+ terpasang.
2. Pasang library: `pip install -r requirements.txt`
3. Jalankan Jupyter: `jupyter notebook`, lalu buka `notebooks/sprint3_analysis.ipynb`.
4. Pilih **Kernel → Restart & Run All**. Notebook dapat dijalankan dari folder `Squad4_Sprint3/` maupun `notebooks/`.
5. File di folder `data/processed/` dan `results/` akan ditulis ulang oleh notebook.

## 8. Daftar file keluaran
```text
Squad4_Sprint3/
├── README.md
├── requirements.txt
├── data/
│   ├── raw/dataset_raw.csv               # dataset simulasi (120 baris)
│   └── processed/dataset_clean.csv       # hasil preprocessing
├── notebooks/
│   └── sprint3_analysis.ipynb            # seluruh proses analisis
└── results/
    ├── information_gain.csv              # Entropy dan Information Gain per atribut
    ├── clustering.csv                    # cluster setiap hari (k=3 terpilih, k=2 pembanding)
    └── clustering_summary.csv            # ringkasan karakteristik cluster (k=2 dan k=3)
```

> Angka pada README diambil dari hasil notebook dengan data simulasi saat ini. Jika data diganti, jalankan ulang notebook dan perbarui README.
