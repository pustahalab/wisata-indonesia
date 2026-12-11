# Kontrak API - Validasi Package Items (Sprint 4)

## POST /api/packages/:id/validate
Memvalidasi ketersediaan seluruh komponen paket secara terpadu.

**Request body**
```json
{ "start_date": "2026-12-22", "pax": 10 }
```

**Response 200 (valid)**
```json
{
  "package_id": 1,
  "valid": true,
  "items": [
    { "type": "destination", "name": "Candi Borobudur", "date": "2026-12-22", "ok": true, "reason": "OK" },
    { "type": "fleet", "name": "Minibus Hiace", "date": "2026-12-22", "ok": true, "reason": "OK" }
  ]
}
```

**Response 200 (tidak valid)** - `valid: false`, item bermasalah berisi `ok: false` dan `reason`
(contoh: `"Unit tersedia 0 < 1"`).

**Response 422** - `pax` melebihi `max_pax` paket.
**Response 404** - paket tidak ditemukan.
