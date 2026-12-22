# Issue #32 — Sistem review terverifikasi & gamifikasi poin (Sprint 6, Squad 2)

PJ: Brigid Pauline Ratu Patty Diaz (frontend) dan Jo Suk Sin (backend). Tenggat 22 Desember 2026.

## 1. Ruang lingkup
- **Review terverifikasi:** hanya wisatawan yang tiketnya sudah dipindai (`ticket_scan_events.scan_status = 'SUCCESS'`, dari Issue #22) di destinasi itu yang boleh menulis ulasan.
- **Gamifikasi poin:** poin masuk ke `users.point_balance` dengan riwayat. Sesuai blueprint, poin diberikan untuk ulasan dan untuk pengajuan destinasi yang disetujui kurator.
- Yang sudah ada di skema: `users.point_balance`, `destinations.rating_avg`, `destinations.review_count`. Belum ada tabel ulasan dan riwayat poin.

## 2. Pembagian kerja

| Orang | Bagian | Hasil kerja |
|---|---|---|
| Jo Suk Sin | Backend | Migration `004`, endpoint ulasan dan poin, aturan verifikasi dan poin, seed data scan, tes, OpenAPI |
| Brigid | Frontend | `portal-ulasan` (Next.js): kunjungan saya + form ulasan, ulasan destinasi, poin saya, moderasi admin |

Titik pertemuan: tombol Approve di dashboard kurator (Issue #7) memanggil endpoint pemberian poin milik Jo.

## 3. Kontrak data (disepakati dulu, lalu dikerjakan paralel)
Semua respons JSON. Error: `{ "message": "..." }` dengan status HTTP yang sesuai.

| Endpoint | Peran | Keterangan |
|---|---|---|
| `GET /users/me/reviewable-visits` | wisatawan | `{ items: [{ visit_id, booking_code, destination_id, destination_name, visit_date, scanned_at }] }`, hanya kunjungan yang sudah dipindai dan belum diulas |
| `POST /destinations/{id}/reviews` | wisatawan | body `{ visit_id, rating, comment }`; 201 `{ review_id, points_awarded }`; 403 bila belum dipindai; 409 bila kunjungan sudah diulas |
| `GET /destinations/{id}/reviews` | publik | `{ destination_name, rating_avg, review_count, items: [Review] }`, hanya `published` |
| `GET /users/me/points` | wisatawan | `{ balance, items: [{ id, points, reason, description, created_at }] }` |
| `GET /admin/reviews` | admin | `{ items: [Review] }` termasuk yang `hidden` |
| `PATCH /reviews/{id}/status` | admin | body `{ status: "published" \| "hidden" }`; memperbarui `rating_avg` dan `review_count` |
| `POST /admin/destinations/{id}/approval-points` | admin | beri poin ke pengaju destinasi yang disetujui kurator; idempoten, 200 `{ points_awarded, already_awarded }`. Dipanggil tombol Approve di dashboard kurator (Issue #7) |

`Review`: `{ review_id, destination_id, destination_name, rating (1-5), comment, verified, author_name, visit_date, created_at, status }`.
`reason` poin: `review_posted`, `destination_approved`, `adjustment`.

## 4. Aturan bisnis (USULAN, perlu disetujui Jo dan tim)
- Satu kunjungan satu ulasan. `visit_id` = `booking_item_id` tiket yang sudah dipindai; unik per `(user_id, booking_item_id)`.
- Komentar 10 sampai 1000 karakter, rating bilangan bulat 1 sampai 5.
- Poin: +10 per ulasan terverifikasi, +50 saat pengajuan destinasi disetujui kurator. Pencatatan poin tidak boleh ganda untuk kejadian yang sama (unik per alasan dan referensi), dan `point_balance` diperbarui dalam transaksi yang sama.
- Batas anti-spam: maksimal 30 poin per hari (WIB) dari ulasan; setelah itu ulasan tetap tersimpan dengan `points_awarded: 0`.
- Level (dihitung di tampilan, usulan): Perintis 0, Penjelajah 100, Petualang 300, Legenda 600.
- Menyembunyikan ulasan mengurangi `review_count` dan menghitung ulang `rating_avg`. Implementasi saat ini TIDAK menarik poin yang sudah diberikan; ubah bila tim memutuskan lain.

## 5. Dependensi dan keputusan terbuka
1. **Scanner Squad 5 (Issue #15).** Dokumen kontrak Issue #22 menyebut penyimpanan scan event masih tanggungan Squad 5. Bila belum menulis `ticket_scan_events`, Jo memakai data seed dan menuliskannya di PR sebagai dependensi.
2. **Autentikasi.** Mekanisme login wisatawan dan admin belum disepakati (PENDING-DECISION). `portal-ulasan` memakai token sementara dari env.
3. **Halaman destinasi** milik Squad 1. Tampilan ulasan di `portal-ulasan` berdiri sendiri; penyematannya ke halaman itu dibicarakan dengan Squad 1.

## 6. Jadwal (18 sampai 22 Desember)
- Jumat–Sabtu: sepakati kontrak; Jo migration dan endpoint inti; Brigid UI dengan data mock.
- Minggu–Senin: sambungkan UI ke API, uji bersama, perbaiki.
- Selasa 22 Desember: PR dan demo.

## 7. Pesan untuk Squad 5
> Halo, Issue #32 (review terverifikasi) memakai `ticket_scan_events` dari Issue #22 sebagai bukti kunjungan. Apakah scanner gerbang sudah menulis ke tabel itu (status SUCCESS, satu baris per unit tiket)? Kalau belum, kira-kira kapan? Kami pakai data seed dulu sampai itu siap.

## 8. Status
- [x] Rencana dan kontrak (dokumen ini)
- [x] `portal-ulasan`: UI dengan data mock
- [x] Backend (`production-api/`): migration, endpoint, seed, tes dengan database tiruan — ditulis, belum dijalankan terhadap PostgreSQL sungguhan; Jo perlu menjalankan migration dan seed, lalu mencoba alurnya
- [ ] Penyambungan UI ke API

## 9. Berkas yang dikumpulkan masing-masing
Supaya dua PR tidak bentrok, tiap orang hanya menyentuh foldernya sendiri.

| Pengumpul | Berkas di repo | Keterangan |
|---|---|---|
| Brigid | `Squad-2/Sprint-6/portal-ulasan/` (seluruh folder) | UI, data mock, tes tampilan |
| Brigid | `Squad-2/Sprint-6/IMPLEMENTATION_PLAN.md` | dikumpulkan sekali oleh Brigid; Jo mengubah status di bagian 8 setelah PR ini digabung |
| Jo | `Squad-2/Sprint-6/production-api/` (seluruh folder) | migration `004`, endpoint, seed, tes, OpenAPI |

Jo tidak mengubah `portal-ulasan/`, dan Brigid tidak mengubah `production-api/`. Perubahan kontrak API dibicarakan berdua dulu, lalu `IMPLEMENTATION_PLAN.md` diperbarui lewat satu PR.
