const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/api');

async function start() {
  const app = createApp({ today: () => '2026-12-21' });
  await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}/api/v1`;
  const call = async (method, path, { body, owner } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(owner ? { 'x-owner-id': owner } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  return { app, call, close: () => new Promise((r) => app.server.close(r)) };
}

test('alur lengkap: pemilik daftar & atur kalender, wisatawan cari & pesan', async () => {
  const { call, close } = await start();
  try {
    let r = await call('POST', '/extranet/accommodations', { owner: 'o1', body: { name: 'Homestay Bu Sri', accommodation_type: 'homestay', address: 'Desa Wisata A', latitude: -7.6, longitude: 110.2 } });
    assert.strictEqual(r.status, 201);
    const accId = r.json.data.accommodation_id;
    r = await call('POST', `/extranet/accommodations/${accId}/rooms`, { owner: 'o1', body: { room_type: 'Standard', capacity: 2, total_rooms: 2, base_price: 300000 } });
    assert.strictEqual(r.status, 201);
    const roomId = r.json.data.room_id;
    r = await call('GET', '/extranet/accommodations', { owner: 'o1' });
    assert.strictEqual(r.json.data.accommodations[0].rooms[0].room_id, roomId);
    assert.strictEqual((await call('GET', '/extranet/accommodations', { owner: 'o-lain' })).json.data.accommodations.length, 0);

    r = await call('PUT', `/extranet/rooms/${roomId}/calendar`, { owner: 'o1', body: { from: '2026-12-24', to: '2026-12-26', price: 400000 } });
    assert.strictEqual(r.status, 200);
    r = await call('GET', `/extranet/rooms/${roomId}/calendar?from=2026-12-24&to=2026-12-25`);
    assert.deepStrictEqual(r.json.data.days.map((d) => d.price), [400000, 400000]);

    r = await call('GET', '/accommodations/search?checkin=2026-12-24&checkout=2026-12-26&guests=3&local_only=true');
    assert.strictEqual(r.json.data.results[0].options[0].rooms_needed, 2);
    assert.strictEqual(r.json.data.results[0].options[0].total_price, 400000 * 2 * 2);

    r = await call('POST', '/accommodations/reservations', { body: { room_id: roomId, checkin: '2026-12-24', checkout: '2026-12-25', quantity: 2, booking_ref: 'BK-1' } });
    assert.strictEqual(r.status, 201);
    r = await call('POST', '/accommodations/reservations', { body: { room_id: roomId, checkin: '2026-12-24', checkout: '2026-12-25', quantity: 1, booking_ref: 'BK-2' } });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.json.code, 'NOT_AVAILABLE');
    r = await call('DELETE', '/accommodations/reservations/BK-1');
    assert.strictEqual(r.status, 200);
  } finally { await close(); }
});

test('transportasi lewat API + integrasi inventaris Squad 5', async () => {
  const { call, close } = await start();
  try {
    let r = await call('POST', '/extranet/transport', { owner: 'o2', body: { service_name: 'Speedboat Samosir', vehicle_type: 'kapal', rental_scheme: 'per_route', route: 'Parapat-Tomok', capacity: 12, units_total: 1, base_price: 800000, price_unit: 'per_trip', address: 'Dermaga Parapat' } });
    assert.strictEqual(r.status, 201);
    const id = r.json.data.transport_id;
    r = await call('GET', '/transport/search?start_date=2026-12-27&pax=10&vehicle_type=kapal');
    assert.strictEqual(r.json.data.results.length, 1);
    r = await call('GET', `/inventory/availability?itemType=transport&itemId=${id}&date=2026-12-27`);
    assert.strictEqual(r.json.data.availableQuota, 1);
    r = await call('POST', '/inventory/consume', { body: { itemType: 'transport', itemId: id, date: '2026-12-27', quantity: 1, bookingRef: 'RES-9:t' } });
    assert.strictEqual(r.status, 201);
    r = await call('GET', '/transport/search?start_date=2026-12-27&pax=10');
    assert.strictEqual(r.json.data.results.length, 0);
    r = await call('POST', '/inventory/restore', { body: { itemType: 'transport', bookingRef: 'RES-9:t' } });
    assert.strictEqual(r.status, 200);
    r = await call('GET', '/transport/search?start_date=2026-12-27&pax=10');
    assert.strictEqual(r.json.data.results.length, 1);
  } finally { await close(); }
});

test('error: tanpa x-owner-id 401, bukan pemilik 403, JSON rusak 400, rute asing 404, metode salah 405', async () => {
  const { call, close, app } = await start();
  try {
    assert.strictEqual((await call('POST', '/extranet/accommodations', { body: {} })).status, 401);
    const a = app.acc.createAccommodation('o1', { name: 'P', accommodation_type: 'villa', address: 'X' });
    const room = app.acc.addRoom('o1', a.accommodation_id, { room_type: 'R', capacity: 2, total_rooms: 1, base_price: 1 });
    assert.strictEqual((await call('PUT', `/extranet/rooms/${room.room_id}/calendar`, { owner: 'o9', body: { from: '2026-12-24', to: '2026-12-24', closed: true } })).status, 403);
    assert.strictEqual((await call('PUT', `/extranet/rooms/${room.room_id}/calendar`, { owner: 'o1', body: { from: 'besok', to: '2026-12-24', closed: true } })).status, 400);
    assert.strictEqual((await call('GET', '/tidak-ada')).status, 404);
    assert.strictEqual((await call('DELETE', '/extranet/accommodations')).status, 405);
    const res = await fetch(`http://127.0.0.1:${app.server.address().port}/api/v1/extranet/accommodations`, { method: 'POST', headers: { 'x-owner-id': 'o1' }, body: '{rusak' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual((await call('GET', '/health')).json.data.status, 'ok');
  } finally { await close(); }
});
