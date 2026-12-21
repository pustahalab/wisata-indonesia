const test = require('node:test');
const assert = require('node:assert');
const { TransportService } = require('../src/transport');
const { RouteService, haversineKm } = require('../src/route');
const { createApp } = require('../src/api');
const { seedDemo } = require('../src/demo');

const TODAY = '2026-12-21';
function setup() {
  const trn = new TransportService({ today: () => TODAY });
  const rt = new RouteService({ transport: trn, today: () => TODAY });
  const boat = trn.createVehicle('o', { service_name: 'Speedboat Parapat', vehicle_type: 'kapal', rental_scheme: 'per_route', route: 'Parapat - Tomok', capacity: 12, units_total: 1, base_price: 800000, price_unit: 'per_trip', address: 'Dermaga Parapat' });
  const N = (name, kind, latitude, longitude) => rt.addNode('o', { name, kind, latitude, longitude }).node_id;
  const A = N('Bandara A', 'airport', -6.12, 106.65), B = N('Bandara B', 'airport', 2.26, 98.99), P = N('Pelabuhan P', 'port', 2.67, 98.94), T = N('Tomok', 'village', 2.66, 98.87);
  const S = (b) => rt.addSegment('o', b);
  const air = S({ from_node: A, to_node: B, mode: 'pesawat', fare_per_pax: 1000000, duration_min: 150 });
  const car = S({ from_node: B, to_node: P, mode: 'mobil', fare_per_vehicle: 400000, capacity: 4, duration_min: 90 });
  const bus = S({ from_node: B, to_node: P, mode: 'bus', fare_per_pax: 50000, duration_min: 150 });
  const ferry = S({ from_node: P, to_node: T, mode: 'kapal', transport_id: boat.transport_id, duration_min: 30 });
  return { trn, rt, boat, A, B, P, T, air, car, bus, ferry };
}

test('rantai tiga ruas: durasi (termasuk buffer) dan biaya dihitung benar', () => {
  const { rt } = setup();
  const e = rt.estimate({ from: 'Bandara A', to: 'Tomok', pax: 3, optimize: 'fastest' });
  assert.strictEqual(e.best.summary, 'pesawat > mobil > kapal');
  assert.strictEqual(e.best.transfers, 2);
  // (150+90) + (90+10) + (30+30)
  assert.strictEqual(e.best.total_duration_min, 400);
  assert.strictEqual(e.best.total_duration_text, '6 j 40 m');
  // 3 x 1.000.000 + 1 mobil (3 pax <= 4) 400.000 + speedboat per trip 800.000
  assert.strictEqual(e.best.total_cost, 3000000 + 400000 + 800000);
  assert.strictEqual(e.best.cost_per_pax, Math.ceil(4200000 / 3));
  assert.deepStrictEqual(e.best.legs.map((l) => l.leg_no), [1, 2, 3]);
});

test('termurah vs tercepat menghasilkan rantai berbeda; tujuan sama digabung ke satu label', () => {
  const { rt } = setup();
  const e = rt.estimate({ from: 'Bandara A', to: 'Tomok', pax: 4, optimize: 'cheapest' });
  assert.strictEqual(e.best.summary, 'pesawat > bus > kapal');
  assert.ok(e.best.labels.includes('Termurah'));
  assert.strictEqual(e.alternatives.length, 1);
  assert.strictEqual(e.alternatives[0].summary, 'pesawat > mobil > kapal');
  assert.ok(e.alternatives[0].labels.includes('Tercepat'));
  assert.ok(e.best.total_cost < e.alternatives[0].total_cost);
  assert.ok(e.best.total_duration_min > e.alternatives[0].total_duration_min);
});

test('jumlah unit mengikuti kapasitas: 5 pax butuh 2 mobil, 13 pax butuh 2 speedboat', () => {
  const { rt } = setup();
  const e = rt.estimate({ from: 'Bandara A', to: 'Pelabuhan P', pax: 5, modes: 'pesawat,mobil' });
  const carLeg = e.best.legs[1];
  assert.strictEqual(carLeg.units, 2);
  assert.strictEqual(carLeg.cost, 800000);
  const e2 = rt.estimate({ from: 'Pelabuhan P', to: 'Tomok', pax: 13 });
  assert.strictEqual(e2.best.legs[0].units, 2);
  assert.strictEqual(e2.best.total_cost, 1600000);
});

test('filter modes dan batas transit', () => {
  const { rt } = setup();
  assert.strictEqual(rt.estimate({ from: 'Bandara A', to: 'Tomok', modes: ['pesawat', 'bus', 'kapal'] }).best.summary, 'pesawat > bus > kapal');
  assert.throws(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', modes: 'pesawat,mobil' }), (e) => e.code === 'NO_ROUTE');
  assert.throws(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', max_transfers: 1 }), (e) => e.code === 'NO_ROUTE' && e.status === 404);
  assert.strictEqual(rt.estimate({ from: 'Bandara A', to: 'Tomok', max_transfers: 2 }).best.transfers, 2);
});

test('ruas dua arah: Tomok ke Bandara A; ruas satu arah tidak bisa dibalik', () => {
  const { rt, A, B } = setup();
  assert.strictEqual(rt.estimate({ from: 'Tomok', to: 'Bandara A' }).best.legs.length, 3);
  rt.addSegment('o', { from_node: B, to_node: A, mode: 'pesawat', fare_per_pax: 900000, duration_min: 150, bidirectional: false });
  const one = rt.addNode('o', { name: 'Hanya Pergi', kind: 'airport', latitude: 0, longitude: 100 }).node_id;
  rt.addSegment('o', { from_node: A, to_node: one, mode: 'pesawat', fare_per_pax: 1, duration_min: 60, bidirectional: false });
  assert.throws(() => rt.estimate({ from: 'Hanya Pergi', to: 'Bandara A' }), (e) => e.code === 'NO_ROUTE');
});

test('ruas armada marketplace mengikuti kalender: ditutup -> dilewati, tarif akhir pekan dipakai', () => {
  const { rt, trn, boat } = setup();
  trn.setCalendar('o', boat.transport_id, { from: '2026-12-26', to: '2026-12-26', price: 1000000 });
  assert.strictEqual(rt.estimate({ from: 'Pelabuhan P', to: 'Tomok', pax: 2, date: '2026-12-26' }).best.total_cost, 1000000);
  assert.strictEqual(rt.estimate({ from: 'Pelabuhan P', to: 'Tomok', pax: 2, date: '2026-12-27' }).best.total_cost, 800000);
  trn.setCalendar('o', boat.transport_id, { from: '2026-12-28', to: '2026-12-28', closed: true });
  assert.throws(() => rt.estimate({ from: 'Pelabuhan P', to: 'Tomok', pax: 2, date: '2026-12-28' }), (e) => {
    assert.strictEqual(e.code, 'NO_ROUTE');
    assert.match(e.skipped[0].reason, /tidak tersedia pada 2026-12-28/);
    return true;
  });
  // armada sudah dipesan penuh pada tanggal itu
  trn.reserve({ transport_id: boat.transport_id, start_date: '2026-12-29', end_date: '2026-12-29', units: 1, booking_ref: 'B1' });
  assert.throws(() => rt.estimate({ from: 'Pelabuhan P', to: 'Tomok', date: '2026-12-29' }), (e) => e.code === 'NO_ROUTE');
});

test('tarif armada per_hour memakai jam dari durasi ruas; per_day dihitung 1 hari', () => {
  const { rt, trn } = setup();
  const hr = trn.createVehicle('o', { service_name: 'Jip per jam', vehicle_type: 'jip', rental_scheme: 'with_driver', capacity: 4, units_total: 2, base_price: 100000, price_unit: 'per_hour', address: 'X' });
  const dy = trn.createVehicle('o', { service_name: 'Mobil harian', vehicle_type: 'mobil', rental_scheme: 'with_driver', capacity: 6, units_total: 2, base_price: 500000, price_unit: 'per_day', address: 'Y' });
  const a = rt.addNode('o', { name: 'Titik 1', kind: 'village', latitude: -7, longitude: 110 }).node_id;
  const b = rt.addNode('o', { name: 'Titik 2', kind: 'village', latitude: -7.1, longitude: 110.1 }).node_id;
  const c = rt.addNode('o', { name: 'Titik 3', kind: 'village', latitude: -7.2, longitude: 110.2 }).node_id;
  rt.addSegment('o', { from_node: a, to_node: b, mode: 'jip', transport_id: hr.transport_id, duration_min: 100 }); // ceil(100/60)=2 jam
  rt.addSegment('o', { from_node: b, to_node: c, mode: 'mobil', transport_id: dy.transport_id, duration_min: 60 });
  assert.strictEqual(rt.estimate({ from: 'Titik 1', to: 'Titik 2', pax: 5 }).best.total_cost, 100000 * 2 * 2); // 2 unit x 2 jam
  assert.strictEqual(rt.estimate({ from: 'Titik 2', to: 'Titik 3', pax: 5, date: '2026-12-30' }).best.total_cost, 500000);
});

test('jarak & durasi diperkirakan dari koordinat bila tidak diisi; jalan kaki gratis', () => {
  const { rt } = setup();
  const a = rt.addNode('o', { name: 'Gerbang', kind: 'destination', latitude: -7.6, longitude: 110.2 }).node_id;
  const b = rt.addNode('o', { name: 'Homestay', kind: 'lodging', latitude: -7.61, longitude: 110.2 }).node_id;
  rt.addSegment('o', { from_node: a, to_node: b, mode: 'jalan_kaki' });
  const km = haversineKm({ latitude: -7.6, longitude: 110.2 }, { latitude: -7.61, longitude: 110.2 });
  const e = rt.estimate({ from: 'Gerbang', to: 'Homestay', pax: 3 });
  assert.strictEqual(e.best.total_cost, 0);
  const dist = Math.round(km * 1.2 * 10) / 10; // jarak lurus x faktor kelokan jalan kaki, dibulatkan 0,1 km
  assert.strictEqual(e.best.total_distance_km, dist);
  assert.strictEqual(e.best.legs[0].travel_min, Math.round((dist / 4.5) * 60));
});

test('validasi input estimasi, simpul, dan ruas', () => {
  const { rt, A, B, trn, boat } = setup();
  const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Bandara A' })), 'SAME_LOCATION');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tidak Ada' })), 'NOT_FOUND');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', pax: 0 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', pax: 1.5 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', optimize: 'terbaik' })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', modes: 'roket' })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', max_transfers: -1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', date: '2026-02-30' })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.estimate({ from: 'Bandara A', to: 'Tomok', date: '2026-12-20' })), 'PAST_DATE');
  assert.strictEqual(code(() => rt.addNode('o', { name: 'Bandara A', kind: 'airport', latitude: 1, longitude: 1 })), 'DUPLICATE');
  assert.strictEqual(code(() => rt.addNode('o', { name: 'X', kind: 'bulan', latitude: 1, longitude: 1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addNode('o', { name: 'X', kind: 'airport', latitude: 91, longitude: 1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addNode('o', { name: 'X', kind: 'airport', latitude: NaN, longitude: 1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: A, mode: 'bus', fare_per_pax: 1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus' })), 'VALIDATION_ERROR');             // tanpa tarif
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus', fare_per_pax: -1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus', fare_per_pax: 1, fare_per_vehicle: 1, capacity: 1 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus', fare_per_vehicle: 1 })), 'VALIDATION_ERROR'); // tanpa capacity
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus', fare_per_pax: 1, duration_min: 0 })), 'VALIDATION_ERROR');
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus', transport_id: boat.transport_id })), 'VALIDATION_ERROR'); // moda != jenis armada
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'kapal', transport_id: 'tidak-ada' })), 'NOT_FOUND');
  assert.strictEqual(code(() => rt.addSegment('o', { from_node: A, to_node: B, mode: 'bus', fare_per_pax: 1 })), null);
  assert.ok(trn);
});

test('API: daftar simpul/ruas lewat HTTP, estimasi dengan query, error 401/404/400', async () => {
  const app = createApp({ today: () => TODAY });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}/api/v1`;
  const call = async (method, path, { body, owner } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(owner ? { 'x-owner-id': owner } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try {
    assert.strictEqual((await call('POST', '/extranet/routes/nodes', { body: { name: 'A', kind: 'airport', latitude: 1, longitude: 1 } })).status, 401);
    const mk = async (name, lat, lng) => (await call('POST', '/extranet/routes/nodes', { owner: 'o', body: { name, kind: 'airport', latitude: lat, longitude: lng } })).json.data.node_id;
    const a = await mk('Bandara Satu', -6, 106), b = await mk('Bandara Dua', 2, 99);
    let r = await call('POST', '/extranet/routes/segments', { owner: 'o', body: { from_node: a, to_node: b, mode: 'pesawat', fare_per_pax: 1200000, duration_min: 150 } });
    assert.strictEqual(r.status, 201);
    r = await call('GET', '/routes/nodes?kind=airport&q=dua');
    assert.deepStrictEqual(r.json.data.nodes.map((n) => n.name), ['Bandara Dua']);
    assert.strictEqual(r.json.data.nodes[0].owner_id, undefined);
    r = await call('GET', `/routes/estimate?from=${encodeURIComponent('Bandara Satu')}&to=${b}&pax=2&date=2026-12-30&optimize=cheapest`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.data.best.total_cost, 2400000);
    assert.strictEqual(r.json.data.best.total_duration_min, 240);
    assert.strictEqual((await call('GET', '/routes/estimate?from=Bandara%20Satu')).status, 400);
    assert.strictEqual((await call('GET', '/routes/estimate?from=Bandara%20Satu&to=Bandara%20Satu')).json.code, 'SAME_LOCATION');
    assert.strictEqual((await call('GET', '/routes/estimate?from=Bandara%20Satu&to=Nowhere')).status, 404);
    assert.strictEqual((await call('GET', '/routes/estimate?from=Bandara%20Satu&to=Bandara%20Dua&pax=abc')).status, 400);
    assert.strictEqual((await call('POST', '/routes/estimate')).status, 405);
    r = await call('GET', '/routes/segments');
    assert.strictEqual(r.json.data.segments.length, 1);
  } finally { await new Promise((r) => app.server.close(r)); }
});

test('data demo: CGK -> Candirejo memakai armada marketplace; bila armada penuh, rute beralih', () => {
  const app = createApp();
  seedDemo(app);
  const e = app.rt.estimate({ from: 'Bandara Soekarno-Hatta (CGK)', to: 'Desa Wisata Candirejo', pax: 6, optimize: 'fastest' });
  assert.strictEqual(e.best.summary, 'pesawat > mobil');
  assert.strictEqual(e.best.legs[1].service_name, 'Rental Avanza Magelang');
  const car = [...app.trn.vehicles.values()].find((v) => v.service_name === 'Rental Avanza Magelang');
  const d = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  app.trn.reserve({ transport_id: car.transport_id, start_date: d, end_date: d, units: 2, booking_ref: 'FULL-1' });
  const e2 = app.rt.estimate({ from: 'Bandara Soekarno-Hatta (CGK)', to: 'Desa Wisata Candirejo', pax: 6, date: d, optimize: 'fastest' });
  assert.ok(e2.best.modes.includes('jip') && !e2.best.modes.includes('mobil'));
  assert.ok(e2.skipped.some((x) => /Rental Avanza Magelang tidak tersedia/.test(x.reason)));
});
