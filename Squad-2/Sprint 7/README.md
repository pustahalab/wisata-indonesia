# Review Terverifikasi & Gamifikasi Poin API (Issue #32, Sprint 6) — bagian backend

REST API NestJS + PostgreSQL untuk ulasan destinasi yang hanya bisa ditulis oleh pengunjung yang tiketnya sudah dipindai, serta poin reward. Kontrak dengan frontend ada di `../IMPLEMENTATION_PLAN.md`; frontend-nya `../portal-ulasan`.

## Endpoint (prefix `/api/v1`)
| Method | Path | Peran | Keterangan |
|---|---|---|---|
| GET | `/users/me/reviewable-visits` | wisatawan | tiket yang sudah dipindai dan belum diulas |
| POST | `/destinations/{id}/reviews` | wisatawan | body `{ visit_id, rating, comment }` → 201 `{ review_id, points_awarded }`; 403 belum dipindai; 409 sudah diulas |
| GET | `/destinations/{id}/reviews?limit&offset` | publik | ulasan `published` + `rating_avg` dan `review_count` |
| GET | `/users/me/points?limit` | wisatawan | saldo dan riwayat poin |
| GET | `/admin/reviews?status&limit&offset` | admin | semua ulasan termasuk `hidden` |
| PATCH | `/reviews/{id}/status` | admin | body `{ status: "published" \| "hidden" }` |
| POST | `/admin/destinations/{id}/approval-points` | admin | +poin untuk pengaju destinasi yang disetujui; aman dipanggil berulang |

Dokumentasi lengkap: `openapi.yaml`.

## Aturan yang dijalankan
- **Verifikasi:** ulasan hanya diterima bila ada baris `ticket_scan_events` berstatus `SUCCESS` milik pengguna itu untuk `visit_id` (= `booking_items.id`) di destinasi tersebut. Label `verified` pada respons dihitung ulang dari data scan.
- **Satu kunjungan satu ulasan:** `UNIQUE (user_id, booking_item_id)`.
- **Poin:** +10 per ulasan, +50 untuk pengajuan destinasi yang disetujui. Dicatat di `point_transactions` dengan `UNIQUE (reason, ref_id)` sehingga tidak bisa ganda, dan `users.point_balance` diperbarui dalam transaksi yang sama.
- **Batas harian:** maksimal 30 poin per hari (WIB) dari ulasan. Setelah batas tercapai ulasan tetap tersimpan dengan `points_awarded: 0`.
- **Rating destinasi:** `destinations.rating_avg` dan `review_count` dihitung ulang dari ulasan `published` dalam transaksi yang sama (saat ulasan dibuat dan saat dimoderasi).
- **Concurrency:** baris destinasi dikunci lebih dulu, lalu baris pengguna (urutan sama di semua alur).
- Nama penulis ditampilkan sebagai nama depan + inisial (contoh: `Dewi A.`).

Nilai poin dapat diubah lewat env: `REVIEW_POINTS`, `APPROVAL_POINTS`, `REVIEW_DAILY_POINT_CAP`.

## Menjalankan
```bash
cd Squad-2/Sprint-6/production-api
cp .env.example .env          # isi DATABASE_URL
npm ci
psql -v ON_ERROR_STOP=1 -f migrations/004_issue32_reviews_points.sql   # setelah skema Sprint-1 dan migration 002
psql -v ON_ERROR_STOP=1 -f seeds/issue32_dev_seed.sql                  # data uji, hanya development
npm test                       # build lalu tes (database tiruan)
npm run start:dev
```

## Mencoba dengan curl (data seed)
```bash
# kunjungan yang bisa diulas
curl -H "x-user-id: 5eed0001-0000-4000-8000-000000000001" http://localhost:3100/api/v1/users/me/reviewable-visits
# kirim ulasan (ganti DEST dan VISIT dari respons di atas)
curl -X POST -H "Content-Type: application/json" -H "x-user-id: 5eed0001-0000-4000-8000-000000000001" \
  -d '{"visit_id":"5eed0003-0000-4000-8000-000000000001","rating":5,"comment":"Pemandangan sangat bagus"}' \
  http://localhost:3100/api/v1/destinations/DEST/reviews
# moderasi (admin)
curl -H "x-user-id: 5eed0001-0000-4000-8000-000000000002" -H "x-user-role: admin" http://localhost:3100/api/v1/admin/reviews
```

## Batasan yang perlu diketahui
- **Autentikasi masih sementara (PENDING-DECISION).** Identitas dibaca dari header `x-user-id` dan `x-user-role` yang harus diisi gateway/JWT guard. Header ini bisa dipalsukan, jadi API tidak boleh diekspos langsung ke publik sebelum guard sungguhan dipasang.
- **Bergantung pada scanner Squad 5.** Tanpa baris `ticket_scan_events` tidak ada kunjungan yang bisa diulas. Dokumen kontrak Issue #22 menyebut penulisan scan event masih tanggungan Squad 5; gunakan `seeds/` sampai itu siap.
- **Menyembunyikan ulasan tidak menarik poin yang sudah diberikan.** Keputusan tim bila ingin berbeda.
- `npm test` memakai database tiruan; uji PostgreSQL sungguhan (dengan skema Sprint-1 tiruan) ada di `test/db/`. Lihat `INTEGRATION.md`.
- Tidak ada rate limit per IP; pembatasan anti-spam hanya batas poin harian.
