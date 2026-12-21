# Kontrak API - Sprint 5 Squad 4

Base URL: `/api/v1` · Format: JSON · Respons sukses `{ "success": true, "data": ... }` · Gagal `{ "success": false, "code": "...", "message": "..." }`
Endpoint `/extranet/*` yang mengubah data memerlukan header `x-owner-id` (sementara, sampai JWT Squad 5 terpasang).
Tanggal berformat `YYYY-MM-DD`. Menginap: `checkin` inklusif, `checkout` eksklusif. Kalender: `from`/`to` inklusif (maks 366 hari).

## Extranet penginapan (pemilik)
| Method | Path | Keterangan |
|---|---|---|
| GET | `/extranet/accommodations` | Properti milik pemilik beserta tipe kamar |
| POST | `/extranet/accommodations` | `{name, accommodation_type (homestay/guesthouse/villa/glamping/hotel), address, latitude?, longitude?, description?, local_owned?}` -> 201 |
| POST | `/extranet/accommodations/:id/rooms` | `{room_type, capacity, total_rooms, base_price}` -> 201 |
| PUT | `/extranet/rooms/:roomId/calendar` | `{from, to, total_rooms?, price?, closed?}` minimal satu field. `price: null` = kembali ke harga dasar |
| GET | `/extranet/rooms/:roomId/calendar?from=&to=` | `days[]: {date, total_rooms, booked, available, price, closed}` |

Aturan `PUT calendar`: `total_rooms` 0..kapasitas fisik tipe kamar dan tidak boleh di bawah kamar terpesan (`409 BELOW_BOOKED`);
tanggal yang sudah punya pesanan tidak bisa ditutup (`409 HAS_BOOKINGS`); tanggal lampau ditolak (`400 PAST_DATE`);
seluruh rentang berhasil atau tidak sama sekali.

## Extranet transportasi (mitra)
| Method | Path | Keterangan |
|---|---|---|
| GET | `/extranet/transport` | Armada milik mitra |
| POST | `/extranet/transport` | `{service_name, vehicle_type (mobil/motor/bus/kapal/jip), rental_scheme (with_driver/without_driver/per_route; alias self_drive), price_unit (per_hour/per_day/per_trip), capacity, units_total, base_price, address, route (wajib bila per_route; per_route wajib per_trip), latitude?, longitude?}` -> 201 |
| PUT | `/extranet/transport/:id/calendar` | `{from, to, units_total?, price?, closed?}` aturan sama dengan kamar |
| GET | `/extranet/transport/:id/calendar?from=&to=` | `days[]: {date, units_total, booked, available, price, closed}` |

## Publik (wisatawan)
| Method | Path | Keterangan |
|---|---|---|
| GET | `/accommodations/search?checkin=&checkout=&guests=&local_only=&max_price=&accommodation_type=` | Tipe kamar tersedia di semua malam; `rooms_needed = ceil(guests / capacity)`; urut harga termurah |
| GET | `/accommodations/rooms/:roomId/quote?checkin=&checkout=&quantity=` | Rincian harga per malam |
| GET | `/transport/search?start_date=&end_date=&pax=&vehicle_type=&rental_scheme=&hours=&trips=&max_price=` | `units = ceil(pax / capacity)`. per_day: start..end inklusif; per_hour butuh `hours` (1-24); per_trip memakai `trips` (default 1) |
| POST | `/accommodations/reservations` | `{room_id, checkin, checkout, quantity, booking_ref}` -> 201 (`idempotent: true` bila diulang) |
| DELETE | `/accommodations/reservations/:bookingRef` | Batal, stok kembali (aman dipanggil ulang) |
| POST | `/transport/reservations` | `{transport_id, start_date, end_date?, pax|units, hours?, trips?, booking_ref}` -> 201 |
| DELETE | `/transport/reservations/:bookingRef` | Batal |

## Integrasi Squad 5 (Inventory Lock, #30)
| Method | Path | Keterangan |
|---|---|---|
| GET | `/inventory/availability?itemType=accommodation|transport&itemId=&date=` | `{totalQuota, soldQuota, availableQuota}` (item tak dikenal -> 404) |
| POST | `/inventory/consume` | Konfirmasi pembayaran: `{itemType, itemId, date, quantity, bookingRef}` memotong stok permanen -> 201 |
| POST | `/inventory/restore` | Refund / lock dibatalkan: `{itemType, bookingRef}` |

`itemId` = `room_id` (accommodation) atau `transport_id` (transport). Satu panggilan = satu malam/hari; bundling multi-malam memanggil per tanggal
dengan `bookingRef` unik per item+tanggal (mis. `RES-123:<itemId>:<date>`).

## Kode error
| HTTP | code | Arti |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `RANGE_TOO_LONG`, `PAST_DATE`, `CAPACITY_EXCEEDED`, `INVALID_JSON` | Input tidak valid |
| 401 | `UNAUTHORIZED` | `x-owner-id` tidak ada |
| 403 | `FORBIDDEN` | Bukan pemilik |
| 404 | `NOT_FOUND` | Data/endpoint tidak ada |
| 405 | `METHOD_NOT_ALLOWED` | |
| 409 | `NOT_AVAILABLE` (+`date`), `BELOW_BOOKED`, `HAS_BOOKINGS`, `BOOKING_REF_USED`, `DUPLICATE` | Konflik stok/data |
