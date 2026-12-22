# Portal Ulasan & Poin (Issue #32, Sprint 6) — bagian frontend

Halaman wisatawan dan admin untuk review terverifikasi dan poin. Kontrak API dan pembagian kerja ada di `../IMPLEMENTATION_PLAN.md`.

| Halaman | Isi |
|---|---|
| `/ulasan` | kunjungan yang sudah dipindai dan bisa diulas, form bintang + komentar |
| `/destinasi/[id]` | rating dan daftar ulasan berlabel Terverifikasi |
| `/poin` | saldo, level, riwayat poin |
| `/admin/ulasan` | moderasi: sembunyikan/pulihkan ulasan |

## Menjalankan
```bash
cd Squad-2/Sprint-6/portal-ulasan
npm ci
npm run dev          # http://localhost:3000
npm run typecheck && npm run lint && npm test
```
Di Windows PowerShell, pakai `npm.cmd` bila `npm` diblokir. Mode development menyediakan tautan `?state=empty`, `?state=error`, dan `?buka=1` (membuka form pertama).

## Memakai API
Salin `.env.example` menjadi `.env.local`, isi `REVIEWS_SOURCE=api`, `REVIEWS_API_URL`, dan `NEXT_PUBLIC_REVIEWS_API_URL`. Untuk uji dengan API Jo, isi juga `REVIEWS_DEV_USER_ID` dan `NEXT_PUBLIC_REVIEWS_DEV_USER_ID` (wisatawan seed), serta `REVIEWS_DEV_ADMIN_ID` dan `NEXT_PUBLIC_REVIEWS_DEV_ADMIN_ID` (admin seed) untuk halaman moderasi. Tanpa itu halaman memakai data mock dan aksi kirim/moderasi hanya simulasi (tidak tersimpan).

## Catatan
- Pembacaan data di `lib/review-service.ts` dan `lib/review-mapper.ts`; aksi dari browser di `lib/review-client.ts`.
- Autentikasi masih PENDING-DECISION; halaman admin belum dibatasi role.
- Aturan poin dan level pada tampilan adalah usulan; nilai final dari backend.
