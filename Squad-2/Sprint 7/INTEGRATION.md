
# Integrasi & status Issue #32 (21 Des 2026)

## Urutan database
skema Sprint-1 (Squad 3) → 002 (#22) → 003 (#22) → 004 (#32) → seed (development saja). Migration 002/003 diambil dari paket Issue #22.

## Menjalankan bersama
1. Backend (`production-api`): `cp .env.example .env`, isi DATABASE_URL, `npm ci && npm run build && npm start` (port 3100).
2. Frontend (`portal-ulasan`): `cp .env.example .env.local`, set REVIEWS_SOURCE=api, REVIEWS_API_URL dan NEXT_PUBLIC_REVIEWS_API_URL=http://localhost:3100/api/v1, serta empat variabel DEV ID; `npm ci && npm run dev` (port 3000).

Tes: backend `npm test`; frontend `npm run typecheck && npm run lint && npm test && npm run build`.
E2E: di database uji kosong jalankan `test/db/sprint1-stub.sql`, migration 002-004, seed, nyalakan API, lalu `node test/db/e2e.js`.

## Kontrak Issue #7 (persetujuan → poin)
Rekomendasi KB (SETUJUI/REVISI/TOLAK) tidak memicu poin. Setelah admin mengubah `destinations.status` menjadi `approved`, layanan approval memanggil `POST /api/v1/admin/destinations/{id}/approval-points` (aman diulang). Sebelum layanan itu ada, pakai form di `/admin/ulasan`. `destinations.submitted_by_user_id` harus terisi.

## Status
- Diuji: API + PostgreSQL 16 dengan **skema Sprint-1 tiruan**, migration 002-004, seed; halaman frontend membaca data API.
- Belum diuji: skema Sprint-1 asli; kirim ulasan/moderasi/poin lewat klik di browser.
- Bergantung pihak lain: scanner Squad 5 (belum ada; hanya data seed), layanan approval, login pengguna.
- Autentikasi belum siap produksi: gateway harus memverifikasi login dan menimpa x-user-id/x-user-role; baru set TRUST_IDENTITY_HEADERS=true. Admin juga dicek ke `users.role`.
- Belum ditangani: poin tidak ditarik saat ulasan disembunyikan; status booking (batal/refund) tidak dicek; belum ada rate limit; daftar moderasi belum berpaginasi; halaman admin frontend tidak dibatasi login.

## Langkah lanjut
Uji dengan skema asli, sepakati autentikasi, sambungkan scanner dan approval.
