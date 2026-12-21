const test = require('node:test');
const assert = require('node:assert/strict');
const { InventoryError, normalizeItems } = require('..');
const { ticket, room, car, service } = require('./fixtures');

function day(service_date, total_units, is_active = true) {
  return { transport_id: car.transport_id, service_date, total_units, is_active };
}

function client(overrides = {}) {
  const data = {
    ticket: [{ id: ticket.ticket_id, daily_quota: 3, is_active: true, day_type: 'weekday' }],
    accommodation: [{ id: room.room_id, total_stock: 2 }],
    transport: [{ id: car.transport_id, active: true, rental_scheme: car.rental_scheme, price_unit: 'per_day' }],
    daily: [],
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
      if (sql.includes('FROM transport_inventory_daily')) {
        assert.match(sql, /ORDER BY d.transport_id, d.service_date FOR UPDATE OF d/);
        tx.calls.push(['daily', ...params]);
        return { rows: data.daily };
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
  const daily = [day(car.start_date, 2), day('2099-06-02', 1)];
  const tx = client({ daily });
  const result = await service().validateAndReserve(tx, [car, room, ticket]);
  assert.equal(result.status, 'validated_and_locked');
  assert.equal(result.items.length, 5);
  assert.deepEqual(tx.calls.map(call => call[0]), ['ticket', 'usage', 'accommodation', 'usage', 'transport', 'daily', 'usage']);
  assert.deepEqual(tx.calls[5], ['daily', [car.transport_id, car.transport_id], [car.start_date, '2099-06-02']]);
  assert.deepEqual(tx.calls[1], ['usage', [ticket.ticket_id], [ticket.visit_date], 'ticket']);
  const reversed = client({ daily });
  await service().validateAndReserve(reversed, [ticket, room, car]);
  assert.deepEqual(tx.calls, reversed.calls);
});

test('array kosong ditolak sebelum transaksi diperiksa', async () => {
  await fails({}, [], 'INVALID_INVENTORY_ITEM');
});

test('urutan hasil stabil ketika UUID dan tanggal lintas jenis sama', () => {
  const lines = [ticket, { ...room, room_id: ticket.ticket_id }, { ...car, transport_id: ticket.ticket_id }];
  const days = normalizeItems(lines);
  assert.deepEqual(normalizeItems([...lines].reverse()), days);
  assert.deepEqual(days.map(day => day.item_type), ['ticket', 'accommodation', 'accommodation', 'transport', 'transport']);
});

test('batas integer PostgreSQL berlaku setelah penggabungan dan batas ekspansi berlaku sebelumnya', () => {
  const maximum = { ...ticket, quantity: 2147483647 };
  assert.equal(normalizeItems([maximum])[0].quantity, maximum.quantity);
  assert.throws(() => normalizeItems([maximum, ticket]), { code: 'INVALID_INVENTORY_ITEM' });
  const longStay = { ...room, check_out: '2114-06-01' };
  assert.throws(() => normalizeItems([longStay, longStay]), { code: 'INVALID_INVENTORY_ITEM' });
});

test('setiap tipe menolak UUID salah, periode kosong serta skema tanpa pemetaan resmi', async () => {
  for (const item of [
    { ...ticket, ticket_id: 'xxxxxxxx-1111-4111-8111-111111111111' },
    { ...room, room_id: null }, { ...car, transport_id: 1 },
    { ...car, end_date: car.start_date }, { ...car, rental_scheme: 'without_driver' },
    { ...car, price_unit: 'per_trip' }, { ...room, check_out: '2099-06-31' },
  ]) await fails({}, [item], 'INVALID_INVENTORY_ITEM', { index: 0 });
});

test('kuota tiket dikurangi jumlah terpesan', async () => {
  const tx = client({ usage: { ticket: [{ id: ticket.ticket_id, day: ticket.visit_date, used: '1' }] } });
  await fails(tx, [ticket], 'INSUFFICIENT_INVENTORY', { available: 2 });
});

test('kuota tiket nol dan stok kamar nol berarti habis, bukan data hilang', async () => {
  const empty = { id: ticket.ticket_id, daily_quota: 0, is_active: true, day_type: 'weekday' };
  await fails(client({ ticket: [empty] }), [ticket], 'INSUFFICIENT_INVENTORY', { available: 0 });
  await fails(client({ accommodation: [{ id: room.room_id, total_stock: 0 }] }),
    [room], 'INSUFFICIENT_INVENTORY', { available: 0 });
  await fails(client({ accommodation: [] }), [room], 'INVENTORY_NOT_FOUND', { item_reference_id: room.room_id });
});

test('stok kamar tidak sah tidak pernah digunakan untuk menghitung kapasitas', async () => {
  for (const total_stock of [null, undefined, -1, 2.5, '3', NaN, Infinity, 2147483648]) {
    const tx = client({ accommodation: [{ id: room.room_id, total_stock }] });
    await fails(tx, [room], 'INVENTORY_DATA_UNAVAILABLE', { item_reference_id: room.room_id });
    assert.equal(tx.calls.length, 1);
  }
});

test('SUM rusak atau tidak presisi ditolak, termasuk saat stok seolah cukup', async () => {
  for (const used of [null, undefined, '', ' ', '1e0', '0.5', '-1', '9007199254740992', false]) {
    const tx = client({ usage: { ticket: [{ id: ticket.ticket_id, day: ticket.visit_date, used }] } });
    await fails(tx, [ticket], 'INVENTORY_DATA_UNAVAILABLE', { visit_date: ticket.visit_date });
  }
});

test('UUID dan tanggal tetap sejajar meski banyak kamar dikunci sekali', async () => {
  const second = { ...room, room_id: car.transport_id, check_in: '2099-06-02' };
  const tx = client({ accommodation: [room, second].map(r => ({ id: r.room_id, total_stock: 3 })) });
  await service().validateAndReserve(tx, [second, room]);
  assert.deepEqual(tx.calls, [
    ['accommodation', [room.room_id, second.room_id]],
    ['usage', [room.room_id, room.room_id, second.room_id],
      ['2099-06-01', '2099-06-02', '2099-06-02'], 'accommodation'],
  ]);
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
  const tx = client({ daily: [day(car.start_date, 1), day('2099-06-02', 3)] });
  const { items } = await service().validateAndReserve(tx, [car]);
  assert.deepEqual(items.map(i => i.visit_date), ['2099-06-01', '2099-06-02']);
});

test('kendaraan tidak cukup pada hari kedua', async () => {
  const tx = client({ daily: [day(car.start_date, 4), day('2099-06-02', 1)],
    usage: { transport: [{ id: car.transport_id, day: '2099-06-02', used: '1' }] } });
  await fails(tx, [car], 'INSUFFICIENT_INVENTORY', { available: 0, visit_date: '2099-06-02' });
});

test('stok kendaraan wajib terverifikasi, aktif dan sesuai skema', async () => {
  await fails(client(), [car], 'TRANSPORT_STOCK_UNAVAILABLE', { visit_date: car.start_date });
  const row = { id: car.transport_id, active: true, rental_scheme: car.rental_scheme, price_unit: 'per_day',
    available_units: 12, capacity_passengers: 20 };
  await fails(client({ transport: [row] }), [car], 'TRANSPORT_STOCK_UNAVAILABLE');
  await fails(client({ transport: [{ ...row, active: false }] }), [car], 'INVENTORY_INACTIVE');
  await fails(client(), [{ ...car, rental_scheme: 'self_drive' }], 'RENTAL_SCHEME_MISMATCH');
  await fails(client({ transport: [] }), [car], 'INVENTORY_NOT_FOUND');
});

test('satu tanggal hilang atau nonaktif menggagalkan keranjang sebelum membaca pemakaian kendaraan', async () => {
  const first = day(car.start_date, 4);
  const tx = client({ daily: [first] });
  await fails(tx, [ticket, room, car], 'TRANSPORT_STOCK_UNAVAILABLE', { visit_date: '2099-06-02' });
  assert.equal(tx.calls.at(-1)[0], 'daily');
  await fails(client({ daily: [first, day('2099-06-02', 2, false)] }), [car],
    'INVENTORY_INACTIVE', { visit_date: '2099-06-02' });
});

test('request per_day tidak dapat mengganti satuan layanan yang dikunci', async () => {
  for (const price_unit of ['per_trip', 'per_hour', null, 'unknown']) {
    const tx = client({ transport: [{ id: car.transport_id, active: true, rental_scheme: car.rental_scheme, price_unit }] });
    await fails(tx, [car], 'TRANSPORT_STOCK_UNAVAILABLE');
    assert.deepEqual(tx.calls, [['transport', [car.transport_id]]]);
  }
});

test('stok kendaraan rusak berbeda dari stok sah yang sudah habis', async () => {
  const first = day(car.start_date, 3);
  for (const units of [null, '', -1, 1.5, '2', 2147483648, Number.MAX_SAFE_INTEGER + 1]) {
    await fails(client({ daily: [first, day('2099-06-02', units)] }), [car], 'TRANSPORT_STOCK_UNAVAILABLE');
  }
  await fails(client({ daily: [first, day('2099-06-02', 0)] }), [car], 'INSUFFICIENT_INVENTORY', { available: 0 });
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
  await fails(client({ daily: [day(car.start_date, 3), day('2099-06-02', 1)] }), [car, { ...car, start_date: '2099-06-02' }],
    'INSUFFICIENT_INVENTORY', { visit_date: '2099-06-02', quantity: 2 });
});

test('periode lintas Februari kabisat dan duplikat dengan skema berbeda', async () => {
  const { items } = await service().validateAndReserve(client(), [
    { ...room, check_in: '2104-02-28', check_out: '2104-03-01' },
  ]);
  assert.deepEqual(items.map(i => i.visit_date), ['2104-02-28', '2104-02-29']);
  await fails({}, [car, { ...car, rental_scheme: 'self_drive' }], 'INVALID_INVENTORY_ITEM');
});

test('transaksi idle, gagal atau status tidak dapat dibaca ditolak sebelum SELECT', async () => {
  for (const getTransactionStatus of [() => 'I', () => 'E', () => null, undefined, 'T']) {
    await fails({ getTransactionStatus }, [ticket], 'INVENTORY_TRANSACTION_REQUIRED');
  }
});

test('snapshot repeatable read ditolak sebelum mengambil lock', async () => {
  const stale = client();
  stale.query = async () => ({ rows: [{ isolation: 'repeatable read' }] });
  await fails(stale, [room], 'INVENTORY_TRANSACTION_REQUIRED');
});

test('kode error, respons publik dan status HTTP sesuai kontrak', () => {
  for (const [status, codes] of [
    [400, ['INVALID_INVENTORY_ITEM']], [403, ['TRANSPORT_STOCK_FORBIDDEN']], [404, ['INVENTORY_NOT_FOUND']],
    [409, ['TRANSPORT_STOCK_IN_USE']],
    [409, ['INVENTORY_INACTIVE', 'TICKET_DAY_MISMATCH', 'RENTAL_SCHEME_MISMATCH', 'INSUFFICIENT_INVENTORY']],
    [500, ['INVENTORY_TRANSACTION_REQUIRED']], [503, ['INVENTORY_DATA_UNAVAILABLE', 'TRANSPORT_STOCK_UNAVAILABLE']],
  ]) {
    for (const code of codes) {
      const error = new InventoryError(code, 'uji', { index: 0 });
      assert.equal(error.getStatus(), status);
      assert.deepEqual(error.getResponse(), { code, message: 'uji', details: { index: 0 } });
    }
  }
});

test('error pg diteruskan tanpa kehilangan SQLSTATE', async () => {
  for (const code of ['40001', '40P01', '25P02']) {
    const error = Object.assign(new Error('database error'), { code });
    const tx = client();
    tx.query = async () => { throw error; };
    await assert.rejects(service().validateAndReserve(tx, [ticket]), e => e === error);
  }
});
