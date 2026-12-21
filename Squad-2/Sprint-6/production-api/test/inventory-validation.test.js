const test = require('node:test');
const assert = require('node:assert/strict');
const { InventoryError } = require('../dist/inventory/inventory.types');
const { ticket, room, car, service } = require('./fixtures');

function client(overrides = {}) {
  const data = {
    ticket: [{ id: ticket.ticket_id, daily_quota: 3, is_active: true, day_type: 'weekday' }],
    accommodation: [{ id: room.room_id, total_stock: 2 }],
    transport: [{ id: car.transport_id, units: 1, active: true, rental_scheme: car.rental_scheme, price_unit: 'per_day' }],
    usage: {},
    ...overrides,
  };
  const tx = {
    calls: [],
    getTransactionStatus: () => 'T',
    async query(sql, params) {
      assert.equal(this, tx);
      assert.ok(params.length);
      assert.match(sql, /^SELECT /);
      assert.doesNotMatch(sql, /\b(BEGIN|COMMIT|ROLLBACK|INSERT|UPDATE\s+\w+\s+SET|DELETE)\b/i);
      assert.ok(!sql.includes(ticket.ticket_id));
      if (sql.includes('current_setting')) return { rows: [{ isolation: 'read committed' }] };
      if (sql.includes('JOIN booking_items')) {
        tx.calls.push(['usage', ...params]);
        return { rows: data.usage[params[2]] ?? [] };
      }
      const table = /FROM (\w+)/.exec(sql)[1];
      const kind = { destination_tickets: 'ticket', accommodation_rooms: 'accommodation', transport_services: 'transport' }[table];
      assert.ok(kind);
      assert.match(sql, /ORDER BY (?:\w\.)?id FOR UPDATE/);
      tx.calls.push([kind, ...params]);
      return { rows: data[kind] };
    },
  };
  return tx;
}

function fails(tx, items, code, details = {}, svc = service()) {
  return assert.rejects(svc.validateAndReserve(tx, items), error => {
    assert.ok(error instanceof InventoryError);
    assert.equal(error.code, code);
    assert.equal(error.getResponse().code, code);
    for (const [key, value] of Object.entries(details)) assert.equal(error.details[key], value);
    return true;
  });
}

test('multi-mitra memakai satu client, mengunci sebelum membaca dan tidak mengelola transaksi', async () => {
  const tx = client();
  const result = await service().validateAndReserve(tx, [car, room, ticket]);
  assert.equal(result.status, 'validated_and_locked');
  assert.equal(result.items.length, 5);
  assert.deepEqual(tx.calls.map(call => call[0]), ['ticket', 'usage', 'accommodation', 'usage', 'transport', 'usage']);
  assert.deepEqual(tx.calls[1], ['usage', [ticket.ticket_id], [ticket.visit_date], 'ticket']);
  const reversed = client();
  await service().validateAndReserve(reversed, [ticket, room, car]);
  assert.deepEqual(tx.calls, reversed.calls);
});

test('kuota tiket dikurangi jumlah terpesan', async () => {
  const tx = client({ usage: { ticket: [{ id: ticket.ticket_id, day: ticket.visit_date, used: '1' }] } });
  await fails(tx, [ticket], 'INSUFFICIENT_INVENTORY', { available: 2 });
});

test('tiket hilang, nonaktif atau salah kategori hari', async () => {
  await fails(client({ ticket: [] }), [ticket], 'INVENTORY_NOT_FOUND');
  await fails(client({ ticket: [{ id: ticket.ticket_id, is_active: false }] }), [ticket], 'INVENTORY_INACTIVE');
  await fails(client(), [{ ...ticket, visit_date: '2099-06-06' }], 'TICKET_DAY_MISMATCH');
});

test('tiket weekend menerima Sabtu dan Minggu, menolak Senin', async () => {
  const tx = client({ ticket: [{ id: ticket.ticket_id, daily_quota: 3, is_active: true, day_type: 'weekend' }] });
  const items = ['2099-06-06', '2099-06-07'].map(visit_date => ({ ...ticket, visit_date }));
  assert.equal((await service().validateAndReserve(tx, items)).items.length, 2);
  await fails(tx, [ticket], 'TICKET_DAY_MISMATCH');
});

test('dua malam tersedia, tanggal keluar dikecualikan', async () => {
  const { items } = await service().validateAndReserve(client(), [room]);
  assert.deepEqual(items.map(i => i.visit_date), ['2099-06-01', '2099-06-02']);
  assert.ok(items.every(i => i.quantity === 2 && i.item_reference_id === room.room_id));
});

test('kamar habis malam kedua menghentikan checkout sebelum transport', async () => {
  const tx = client({ usage: { accommodation: [{ id: room.room_id, day: '2099-06-02', used: '2' }] } });
  await fails(tx, [ticket, car, room], 'INSUFFICIENT_INVENTORY', { visit_date: '2099-06-02', available: 0 });
  assert.deepEqual(tx.calls.map(call => call[0]), ['ticket', 'usage', 'accommodation', 'usage']);
});

test('sewa kendaraan diperiksa selama dua hari', async () => {
  const { items } = await service().validateAndReserve(client(), [car]);
  assert.deepEqual(items.map(i => i.visit_date), ['2099-06-01', '2099-06-02']);
});

test('kendaraan tidak cukup pada hari kedua', async () => {
  const tx = client({ usage: { transport: [{ id: car.transport_id, day: '2099-06-02', used: '1' }] } });
  await fails(tx, [car], 'INSUFFICIENT_INVENTORY', { available: 0, visit_date: '2099-06-02' });
});

test('stok kendaraan wajib terverifikasi, aktif dan sesuai skema', async () => {
  await fails(client(), [car], 'TRANSPORT_STOCK_UNAVAILABLE', {}, service(false));
  const row = { id: car.transport_id, active: true, units: null, capacity_passengers: 20 };
  await fails(client({ transport: [row] }), [car], 'TRANSPORT_STOCK_UNAVAILABLE');
  await fails(client({ transport: [{ ...row, active: false, units: 5 }] }), [car], 'INVENTORY_INACTIVE');
  await fails(client(), [{ ...car, rental_scheme: 'self_drive' }], 'RENTAL_SCHEME_MISMATCH');
  await fails(client({ transport: [] }), [car], 'INVENTORY_NOT_FOUND');
});

test('request per_day tidak dapat mengganti satuan layanan yang dikunci', async () => {
  for (const price_unit of ['per_trip', 'per_hour', null, 'unknown']) {
    const tx = client({ transport: [{ id: car.transport_id, active: true, rental_scheme: car.rental_scheme, units: 1, price_unit }] });
    await fails(tx, [car], 'TRANSPORT_STOCK_UNAVAILABLE');
    assert.deepEqual(tx.calls, [['transport', [car.transport_id]]]);
  }
});

test('stok kendaraan rusak berbeda dari stok sah yang sudah habis', async () => {
  const row = { id: car.transport_id, active: true, rental_scheme: car.rental_scheme, price_unit: 'per_day' };
  for (const units of [null, -1, 1.5, '2', Number.MAX_SAFE_INTEGER + 1]) {
    await fails(client({ transport: [{ ...row, units }] }), [car], 'TRANSPORT_STOCK_UNAVAILABLE');
  }
  await fails(client({ transport: [{ ...row, units: 0 }] }), [car], 'INSUFFICIENT_INVENTORY', { available: 0 });
});

test('jumlah nol, negatif, pecahan, string dan overflow ditolak sebelum SQL', async () => {
  for (const quantity of [0, -1, 1.5, NaN, Infinity, '1', null, 2147483648]) {
    await fails({}, [{ ...ticket, quantity }], 'INVALID_INVENTORY_ITEM');
  }
});

test('tipe, UUID, tanggal, periode dan satuan salah ditolak sebelum SQL', async () => {
  for (const items of [
    [], null, [null], [{ ...ticket, item_type: 'destination' }], [{ ...room, room_id: 'hotel' }],
    [{ ...ticket, visit_date: '2099-02-29' }], [{ ...ticket, visit_date: '2000-01-01' }],
    [{ ...ticket, visit_date: '2099-6-1' }], [{ ...room, check_out: room.check_in }],
    [{ ...car, end_date: '2099-05-31' }], [{ ...car, price_unit: 'per_hour' }],
    [{ ...room, check_out: '9999-12-31' }], [ticket, { ...car, rental_scheme: 'unknown' }],
  ]) await fails({}, items, 'INVALID_INVENTORY_ITEM');
});

test('duplikat UUID beda kapitalisasi tidak bisa melewati kuota', async () => {
  const tx = client();
  await fails(tx, [ticket, { ...ticket, ticket_id: ticket.ticket_id.toUpperCase() }],
    'INSUFFICIENT_INVENTORY', { quantity: 6 });
  assert.deepEqual(tx.calls[0], ['ticket', [ticket.ticket_id]]);
});

test('beberapa UUID dikunci terurut sekali dan duplikat yang cukup dikembalikan sebagai satu baris', async () => {
  const other = { ...ticket, ticket_id: '11111111-1111-4111-8111-111111111111' };
  const tx = client({ ticket: [ticket, other].map(t => ({
    id: t.ticket_id, daily_quota: 6, is_active: true, day_type: 'weekday',
  })) });
  const { items } = await service().validateAndReserve(tx, [ticket, other, ticket]);
  assert.deepEqual(tx.calls[0], ['ticket', [other.ticket_id, ticket.ticket_id]]);
  assert.deepEqual(items.map(i => i.quantity), [3, 6]);
});

test('periode tumpang tindih dijumlahkan hanya pada hari yang sama', async () => {
  await fails(client(), [room, { ...room, check_in: '2099-06-02', check_out: '2099-06-04' }],
    'INSUFFICIENT_INVENTORY', { visit_date: '2099-06-02', quantity: 4 });
  await fails(client(), [car, { ...car, start_date: '2099-06-02' }],
    'INSUFFICIENT_INVENTORY', { visit_date: '2099-06-02', quantity: 2 });
});

test('periode lintas Februari kabisat dan duplikat dengan skema berbeda', async () => {
  const { items } = await service().validateAndReserve(client(), [
    { ...room, check_in: '2104-02-28', check_out: '2104-03-01' },
  ]);
  assert.deepEqual(items.map(i => i.visit_date), ['2104-02-28', '2104-02-29']);
  await fails({}, [car, { ...car, rental_scheme: 'self_drive' }], 'INVALID_INVENTORY_ITEM');
});

test('menolak autocommit dan snapshot repeatable read', async () => {
  const tx = client();
  tx.getTransactionStatus = () => 'I';
  await fails(tx, [ticket], 'INVENTORY_TRANSACTION_REQUIRED');
  const stale = client();
  stale.query = async () => ({ rows: [{ isolation: 'repeatable read' }] });
  await fails(stale, [room], 'INVENTORY_TRANSACTION_REQUIRED');
});

test('error pg diteruskan tanpa kehilangan SQLSTATE', async () => {
  const error = Object.assign(new Error('serialization failure'), { code: '40001' });
  const tx = client();
  tx.query = async () => { throw error; };
  await assert.rejects(service().validateAndReserve(tx, [ticket]), e => e === error);
});
