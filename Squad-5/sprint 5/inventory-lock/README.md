# 🔒 Sprint 5 · Squad 5 — Inventory Locking 15 Menit (Redis Redlock)

**Issue:** [#30 — Inventory Locking 15 Menit (Redis Redlock)](https://github.com/pustahalab/wisata-indonesia/issues/30)  
**Squad:** Squad 5 — Core Infrastructure, Escrow Payment & AI Smart Services  
**Lokasi:** `Squad-5/sprint 5/inventory-lock/`  
**Port Layanan Backend:** `3003` _(agar tidak bentrok dengan Issue #25: Michael `3001` dan Imanuel `3002`)_

---

## 🎯 Tujuan & Acuan Arsitektur

Mencegah terjadinya **Overbooking / Race Condition** ketika dua atau lebih wisatawan memesan kuota terakhir (kamar homestay, kursi transportasi lokal, tiket wisata, atau paket tur) pada tanggal kunjungan yang sama secara bersamaan.

Mengacu pada **Dokumen Arsitektur NusantaraGo Bagian 4 (_Two-Tier Concurrency Control_)**:

1. **Tier 1 — Redis Distributed Lock (TTL 15 Menit / `900.000 ms`):**
   - Format Key Resmi: `lock:inventory:{item_type}:{item_id}:{date}`
   - Jenis item (`item_type`): `ticket`, `accommodation`, `transport`, `package`
   - Lock menggunakan **`lockToken` unik (UUID)** agar hanya pemegang kunci yang sah yang dapat melakukan konfirmasi (`confirm`) atau pelepasan kunci (`release`).
   - Jika 15 menit habis tanpa pembayaran, lock otomatis kedaluwarsa (_auto-expire_) dan kuota kembali tersedia.
   - Mendukung **Atomic Multi-Item Bundling**: jika wisatawan memesan paket kombinasi (tiket + penginapan + transportasi) dan 1 item gagal dikunci, seluruh item lain yang sempat terkunci otomatis di-_rollback_ (dilepas).
2. **Tier 2 — Validasi Kuota Atomik:**
   - Memastikan `totalQuota - soldQuota - lockedQuota >= requestedQty` sebelum reservasi disetujui, sehingga stok tidak pernah minus.

---

## 👥 Pembagian Tugas 2 Orang (George & Rafael)

Pengerjaan Issue #30 dibagi secara jelas untuk **2 orang** dalam satu folder terpadu agar mudah diintegrasikan dan didemokan ke Product Owner:

### 1️⃣ Rafael Elano Prasetya — _Core Redlock Engine & Inventory Stock Service_

**Fokus:** Mesin penguncian terdistribusi 15 menit, koneksi Redis (dengan _in-memory fallback_), data stok, dan logika reservasi/rollback multi-item.

| Berkas Tanggung Jawab                   | Keterangan                                                                                                                   | Status Awal        |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `backend/services/redlock.service.js`   | **Contoh Lengkap:** Implementasi inti Redlock (`acquireLock`, `releaseLock`, `extendLock`, key builder `lock:inventory:...`) | ✅ Lengkap (Acuan) |
| `backend/config/redis.js`               | Koneksi Redis (`ioredis`) ke `localhost:6379` + _fallback_ otomatis ke mode in-memory jika Redis offline                     | 📝 TODO Rafael     |
| `backend/data/inventory.mock.js`        | Data simulasi kuota harian (Tiket, Kamar Homestay, Transportasi) termasuk item dengan stok kritis (`1` sisa)                 | 📝 TODO Rafael     |
| `backend/services/inventory.service.js` | Logika cek stok, kunci single & multi-item bundling + _atomic rollback_, konfirmasi potong stok, dan pembatalan              | 📝 TODO Rafael     |

---

### 2️⃣ George Blaciano Kunemara Putra — _REST API Endpoints, Race Condition Test & Demo UI_

**Fokus:** Menyediakan API HTTP Express (Port `3003`), validasi respons (`200`, `400`, `403`, `409 Conflict`), pembuktian simulasi _race condition_, dan antarmuka demo visual.

| Berkas Tanggung Jawab                             | Keterangan                                                                                                                           | Status Awal    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| `backend/app.js` & `backend/server.js`            | Konfigurasi Express, CORS, `/health`, dan registrasi route di port `3003`                                                            | 📝 TODO George |
| `backend/controllers/inventoryLock.controller.js` | Handler request/response HTTP dan pemetaan error ke HTTP status `409 Conflict` / `403 Forbidden`                                     | 📝 TODO George |
| `backend/routes/inventoryLock.routes.js`          | Definisi endpoint `/api/v1/inventory/...`                                                                                            | 📝 TODO George |
| `backend/tests/redlock.test.js`                   | Uji otomatis (Node `assert`): lock 15 mnt, anti-tamper token, multi-item rollback, & **simulasi _race condition_ 10 user bersamaan** | 📝 TODO George |
| `frontend/pages/inventory-lock-demo.jsx`          | Halaman web demo interaktif: simulasi 2 user berebut stok terakhir + timer hitung mundur 15 menit                                    | 📝 TODO George |

---

## 📁 Struktur Direktori

```text
inventory-lock/
├── README.md
├── .env.example
├── backend/
│   ├── package.json
│   ├── server.js
│   ├── app.js
│   ├── config/
│   │   └── redis.js                       (Rafael)
│   ├── data/
│   │   └── inventory.mock.js              (Rafael)
│   ├── services/
│   │   ├── redlock.service.js             (Rafael - Contoh Lengkap)
│   │   └── inventory.service.js           (Rafael)
│   ├── controllers/
│   │   └── inventoryLock.controller.js    (George)
│   ├── routes/
│   │   └── inventoryLock.routes.js        (George)
│   └── tests/
│       └── redlock.test.js                (George)
└── frontend/
    ├── package.json
    └── pages/
        └── inventory-lock-demo.html        (George)
```

---

## 🔌 Kontrak API Backend (Kesepakatan Rafael & George)

| Method | Endpoint                    | Deskripsi                                                                       | HTTP Status           |
| ------ | --------------------------- | ------------------------------------------------------------------------------- | --------------------- |
| `GET`  | `/health`                   | Cek status server & mode penyimpanan (`redis` / `memory`)                       | `200`                 |
| `GET`  | `/api/v1/inventory`         | Daftar item wisata, sisa kuota tersedia, & daftar lock aktif (beserta sisa TTL) | `200`                 |
| `POST` | `/api/v1/inventory/lock`    | Mengunci 1 item atau multi-item selama 15 menit                                 | `201` / `409`         |
| `POST` | `/api/v1/inventory/confirm` | Konfirmasi pembayaran: validasi `lockToken`, potong stok permanen, lepas lock   | `200` / `403` / `409` |
| `POST` | `/api/v1/inventory/release` | Batalkan reservasi dan lepas lock sebelum 15 menit (wajib `lockToken` sah)      | `200` / `403`         |

### Contoh Payload `POST /api/v1/inventory/lock` (Multi-Item Bundling)

```json
{
  "userId": "USR-WISATAWAN-01",
  "items": [
    {
      "itemType": "ticket",
      "itemId": "TKT-BOROBUDUR",
      "date": "2026-12-20",
      "quantity": 1
    },
    {
      "itemType": "accommodation",
      "itemId": "HOMESTAY-CANDI-01",
      "date": "2026-12-20",
      "quantity": 1
    }
  ]
}
```

### Contoh Respons Sukses (`201 Created`)

```json
{
  "success": true,
  "message": "Inventory berhasil dikunci selama 15 menit",
  "data": {
    "reservationId": "RES-1733800000-abc",
    "expiresAt": "2026-12-10T05:00:00.000Z",
    "ttlMs": 900000,
    "locks": [
      {
        "key": "lock:inventory:ticket:TKT-BOROBUDUR:2026-12-20",
        "lockToken": "9f8c7d6e-...",
        "expiresAt": "2026-12-10T05:00:00.000Z"
      }
    ]
  }
}
```

### Contoh Respons Saat Bentrok / Race Condition (`409 Conflict`)

```json
{
  "success": false,
  "code": "INVENTORY_LOCKED",
  "message": "Stok item sedang dikunci oleh pengguna lain. Silakan coba lagi beberapa menit lagi.",
  "retryAfterSeconds": 842
}
```

---

## 🚀 Cara Menjalankan & Pengujian

1. _(Opsional)_ Jika ingin memakai Redis Docker dari konfigurasi Sprint 2:

   ```powershell
   cd ..\..\sprint-2
   docker compose up -d redis
   ```

   _(Jika Redis tidak dijalankan, layanan tetap berjalan menggunakan mode `in-memory fallback`)._

2. Jalankan backend & pengujian otomatis:
   ```powershell
   cd backend
   npm install
   npm test
   npm start
   ```

---

## ✅ Checklist Verifikasi Demo Sprint 5 (15 Desember 2026)

- [ ] Key Redis/Redlock memakai format resmi `lock:inventory:{item_type}:{item_id}:{date}`
- [ ] TTL lock disetel **15 menit (900.000 ms)** dan otomatis lepas jika waktu habis
- [ ] _Multi-item bundling_ melakukan _atomic rollback_ jika salah satu item gagal dikunci
- [ ] `release` dan `confirm` menolak request dengan `lockToken` yang tidak cocok (`403 Forbidden`)
- [ ] Uji simulasi _race condition_ (10 request serentak ke 1 kuota terakhir) meloloskan tepat **1** request dan menolak **9** sisanya (`409 Conflict`)
