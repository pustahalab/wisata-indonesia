# Kontrak API - Sprint 5 (Extranet Penginapan, Marketplace Transportasi, Kalkulator Rute)

Base URL: `/api/v1` · Format: JSON · Respons sukses `{ "success": true, "data": ... }` · Gagal `{ "success": false, "code": "...", "message": "..." }`
Endpoint `/extranet/*` yang mengubah data memerlukan header `x-owner-id` (sementara, sampai autentikasi JWT terpasang).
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

## Kalkulator estimasi rute multi-moda
Simpul = titik (bandara, pelabuhan, stasiun, terminal, desa, destinasi, penginapan). Ruas = satu moda antar dua simpul. Nama simpul atau `node_id` diterima pada `from`/`to`.

| Method | Path | Keterangan |
|---|---|---|
| POST | `/extranet/routes/nodes` | `{name, kind (airport/port/station/terminal/village/destination/lodging), latitude, longitude}` -> 201. Nama unik (tanpa beda huruf besar/kecil) |
| POST | `/extranet/routes/segments` | `{from_node, to_node, mode (pesawat/kereta/bus/mobil/jip/motor/kapal/jalan_kaki), name?, bidirectional? (default true), distance_km?, duration_min?, <tarif>}` -> 201 |
| GET | `/routes/nodes?kind=&q=` | Daftar simpul (filter jenis / sebagian nama) |
| GET | `/routes/segments` | Daftar ruas |
| GET | `/routes/estimate?from=&to=&pax=&date=&optimize=&modes=&max_transfers=` | Estimasi rute, lihat di bawah |

Tarif ruas (isi **tepat satu**, kecuali `jalan_kaki` yang gratis):
`fare_per_pax` | `fare_per_vehicle` + `capacity` | `transport_id` (armada marketplace; moda ruas harus sama dengan `vehicle_type` armada).
`distance_km` kosong = haversine x faktor kelokan moda; `duration_min` kosong = jarak / kecepatan moda.

Parameter `GET /routes/estimate`:
| Parameter | Default | Keterangan |
|---|---|---|
| `from`, `to` | wajib | `node_id` atau nama simpul |
| `pax` | 1 | 1..500. `units = ceil(pax / kapasitas)` untuk carter dan armada |
| `date` | kosong | `YYYY-MM-DD`, tidak boleh lampau. Diisi: ruas armada memakai harga kalender dan dilewati bila tidak tersedia |
| `optimize` | `fastest` | `fastest` / `cheapest` / `fewest_transfers` |
| `modes` | semua | daftar moda dipisah koma, mis. `pesawat,bus,kapal` |
| `max_transfers` | 3 | 0..6 (jumlah ruas maksimal = `max_transfers + 1`) |

Respons `data`:
```json
{
  "from": {"node_id": "...", "name": "Bandara Soekarno-Hatta (CGK)"}, "to": {"node_id": "...", "name": "Tomok, Samosir"},
  "pax": 4, "date": null, "optimize": "fastest", "max_transfers": 3,
  "best": {
    "labels": ["Tercepat", "Transit paling sedikit"], "summary": "pesawat > mobil > kapal", "transfers": 2,
    "total_distance_km": 1389.9, "total_travel_min": 270, "total_buffer_min": 130,
    "total_duration_min": 400, "total_duration_text": "6 j 40 m", "total_cost": 7050000, "cost_per_pax": 1762500,
    "legs": [{"leg_no": 1, "segment_id": "...", "name": "Penerbangan CGK - Silangit",
              "from_name": "Bandara Soekarno-Hatta (CGK)", "to_name": "Bandara Silangit (DTB)", "mode": "pesawat",
              "distance_km": 1325.4, "travel_min": 150, "travel_text": "2 j 30 m", "buffer_min": 90, "duration_min": 240,
              "pricing": "per_pax", "units": null, "cost": 5800000, "transport_id": null}]
  },
  "alternatives": [ { "...": "rute lain dengan struktur sama, mis. label Termurah" } ],
  "skipped": [{"segment_id": "...", "from_name": "...", "to_name": "...", "mode": "kapal", "reason": "Speedboat Parapat tidak tersedia pada 2026-12-28"}],
  "note": "Estimasi indikatif; ..."
}
```
`pricing`: `per_pax`, `per_vehicle`, `gratis`, atau `armada:<price_unit>`. `total_duration_min` = jumlah durasi tempuh + waktu tunggu semua ruas.
`labels` pada setiap rute menyebut pilihan urutan yang dimenangkannya; dua pilihan yang menghasilkan rantai sama digabung ke satu rute.
Ruas yang dilewati karena armada tidak tersedia/kapasitas kurang dilaporkan di `skipped`.

## Antarmuka Inventory Locking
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
| 400 | `VALIDATION_ERROR`, `RANGE_TOO_LONG`, `PAST_DATE`, `CAPACITY_EXCEEDED`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE`, `SAME_LOCATION` | Input tidak valid (`SAME_LOCATION`: asal sama dengan tujuan) |
| 401 | `UNAUTHORIZED` | `x-owner-id` tidak ada |
| 403 | `FORBIDDEN` | Bukan pemilik |
| 404 | `NOT_FOUND`, `NO_ROUTE` | Data/endpoint tidak ada; `NO_ROUTE`: tidak ada rantai ruas dalam batas transit (respons memuat `skipped`) |
| 405 | `METHOD_NOT_ALLOWED` | |
| 409 | `NOT_AVAILABLE` (+`date`), `BELOW_BOOKED`, `HAS_BOOKINGS`, `BOOKING_REF_USED`, `DUPLICATE` | Konflik stok/data (`DUPLICATE` juga untuk nama simpul yang sudah ada) |
