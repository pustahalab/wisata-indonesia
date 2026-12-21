const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const code = (c) => (e) => e.code === c;

test('validasi skema sewa & satuan harga', () => {
  const { trn } = setup();
  const base = { service_name: 'X', vehicle_type: 'kapal', rental_scheme: 'per_route', capacity: 10, units_total: 1, base_price: 1, price_unit: 'per_trip', address: 'A', route: 'Parapat-Tomok' };
  assert.ok(trn.createVehicle('o', base));
  assert.throws(() => trn.createVehicle('o', { ...base, service_name: 'Y', price_unit: 'per_day' }), code('VALIDATION_ERROR')); // per_route harus per_trip
  assert.ok(trn.createVehicle('o', { ...base, service_name: 'Z', rental_scheme: 'with_driver', route: undefined })); // with_driver + per_trip sah (bus Sprint 1)
  assert.throws(() => trn.createVehicle('o', { ...base, service_name: 'Q', route: undefined }), code('VALIDATION_ERROR'));
  assert.throws(() => trn.createVehicle('o', { ...base, service_name: 'W', vehicle_type: 'pesawat' }), code('VALIDATION_ERROR'));
  assert.throws(() => trn.createVehicle('o', { ...base, service_name: 'V', capacity: 0 }), code('VALIDATION_ERROR'));
  // alias self_drive dari dokumen arsitektur
  const sd = trn.createVehicle('o', { service_name: 'Motor', vehicle_type: 'motor', rental_scheme: 'self_drive', capacity: 2, units_total: 5, base_price: 100000, price_unit: 'per_day', address: 'B' });
  assert.strictEqual(sd.rental_scheme, 'without_driver');
});

test('harga per_day: unit = ceil(pax/kapasitas), hari inklusif', () => {
  const { trn, car } = setup();
  const q = trn.quote(car.transport_id, { start_date: '2026-12-22', end_date: '2026-12-24', pax: 8 }); // 3 hari, 2 unit
  assert.strictEqual(q.units, 2);
  assert.strictEqual(q.total_price, 500000 * 3 * 2);
});

test('harga per_trip & per_hour', () => {
  const { trn, jeep } = setup();
  assert.strictEqual(trn.quote(jeep.transport_id, { start_date: '2026-12-22', pax: 4, trips: 2 }).total_price, 600000 * 2);
  const h = trn.createVehicle('owner-2', { service_name: 'Ojek Wisata', vehicle_type: 'motor', rental_scheme: 'with_driver', capacity: 1, units_total: 5, base_price: 30000, price_unit: 'per_hour', address: 'C' });
  assert.strictEqual(trn.quote(h.transport_id, { start_date: '2026-12-22', pax: 2, hours: 3 }).total_price, 30000 * 3 * 2);
  assert.throws(() => trn.quote(h.transport_id, { start_date: '2026-12-22', pax: 2 }), code('VALIDATION_ERROR')); // jam wajib
  assert.throws(() => trn.quote(h.transport_id, { start_date: '2026-12-22', pax: 2, hours: 25 }), code('VALIDATION_ERROR'));
});

test('kapasitas tidak cukup bila units dipaksa terlalu kecil', () => {
  const { trn, car } = setup();
  assert.throws(() => trn.quote(car.transport_id, { start_date: '2026-12-22', pax: 13, units: 2 }), code('CAPACITY_EXCEEDED'));
});

test('kalender unit: tutup, atur jumlah unit, harga khusus akhir pekan', () => {
  const { trn, car } = setup();
  trn.setCalendar('owner-2', car.transport_id, { from: '2026-12-26', to: '2026-12-27', price: 650000, units_total: 1 });
  const q = trn.quote(car.transport_id, { start_date: '2026-12-26', end_date: '2026-12-27', pax: 6 });
  assert.strictEqual(q.total_price, 650000 * 2);
  assert.strictEqual(trn.quote(car.transport_id, { start_date: '2026-12-26', pax: 12 }).available, false); // butuh 2 unit, hanya 1
  assert.throws(() => trn.setCalendar('owner-1', car.transport_id, { from: '2026-12-26', to: '2026-12-26', closed: true }), code('FORBIDDEN'));
});

test('reservasi memotong unit di semua hari, batal mengembalikan, atomik & idempotent', () => {
  const { trn, car } = setup();
  const b = trn.reserve({ transport_id: car.transport_id, start_date: '2026-12-22', end_date: '2026-12-23', pax: 6, booking_ref: 'T1' });
  assert.strictEqual(b.units, 1);
  assert.strictEqual(trn.reserve({ transport_id: car.transport_id, start_date: '2026-12-22', end_date: '2026-12-23', pax: 6, booking_ref: 'T1' }).idempotent, true);
  assert.strictEqual(trn.getCalendar(car.transport_id, '2026-12-22', '2026-12-23').every((d) => d.available === 1), true);
  // butuh 2 unit di 22-24: gagal di 22 (sisa 1) dan tidak mengubah hari lain
  assert.throws(() => trn.reserve({ transport_id: car.transport_id, start_date: '2026-12-23', end_date: '2026-12-24', pax: 12, booking_ref: 'T2' }), code('NOT_AVAILABLE'));
  assert.strictEqual(trn.getCalendar(car.transport_id, '2026-12-24', '2026-12-24')[0].booked, 0);
  trn.cancel('T1'); trn.cancel('T1');
  assert.strictEqual(trn.getCalendar(car.transport_id, '2026-12-22', '2026-12-23').every((d) => d.available === 2), true);
});

test('race condition: unit terakhir hanya terjual sekali', async () => {
  const { trn, jeep } = setup();
  trn.setCalendar('owner-2', jeep.transport_id, { from: '2026-12-30', to: '2026-12-30', units_total: 1 });
  const rs = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => Promise.resolve().then(() =>
    trn.reserve({ transport_id: jeep.transport_id, start_date: '2026-12-30', pax: 4, booking_ref: `J${i}` }))));
  assert.strictEqual(rs.filter((r) => r.status === 'fulfilled').length, 1);
});

test('pencarian marketplace: filter jenis/skema, urut harga termurah, lewati yang penuh', () => {
  const { trn, car, jeep } = setup();
  let r = trn.search({ start_date: '2026-12-22', pax: 4 });
  assert.deepStrictEqual(r.map((x) => x.service_name), ['Rental Avanza', 'Jip Merapi']); // 500rb < 600rb
  assert.deepStrictEqual(trn.search({ start_date: '2026-12-22', pax: 4, vehicle_type: 'jip' }).map((x) => x.service_name), ['Jip Merapi']);
  trn.setCalendar('owner-2', car.transport_id, { from: '2026-12-22', to: '2026-12-22', closed: true });
  assert.deepStrictEqual(trn.search({ start_date: '2026-12-22', pax: 4 }).map((x) => x.service_name), ['Jip Merapi']);
  assert.strictEqual(trn.search({ start_date: '2026-12-22', pax: 4, max_price: 100000 }).length, 0);
  assert.ok(jeep);
});
