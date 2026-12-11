# Skenario Pengujian - Sprint 4 (Issue #19)

| No | Skenario | Input | Hasil yang Diharapkan |
|----|----------|-------|------------------------|
| 1 | Semua komponen tersedia | Mulai 22 Des 2026, 10 pax | VALID, semua item OK |
| 2 | Jumlah peserta melebihi batas paket | 22 Des 2026, 15 pax | TIDAK VALID: pax > max_pax |
| 3 | Kuota tiket, kamar, dan armada tidak cukup | 23 Des 2026, 5 pax | TIDAK VALID: ada item yang gagal |
| 4 | Item punya lebih dari 1 FK (data salah) | Insert package_items dengan destination_id dan lodging_id sekaligus | Ditolak oleh constraint `chk_one_fk` |
| 5 | Hapus paket | DELETE tour_packages | package_items ikut terhapus (CASCADE) |

Cara menjalankan skenario 1-3: `node package_validation.js`
