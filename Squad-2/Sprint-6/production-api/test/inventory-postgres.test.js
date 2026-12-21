const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { Pool } = require('pg');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { TransportInventoryStockService } = require('..');
const { service, ticket, room, car } = require('./fixtures');
const migration = direction => readFileSync(join(__dirname, '../migrations/001_transport_inventory_daily.' + direction + '.sql'), 'utf8');

// Only run against an explicitly supplied disposable database. Never use DATABASE_URL.
const url = process.env.INVENTORY_TEST_DATABASE_URL;
const options = { skip: url ? false : 'INVENTORY_TEST_DATABASE_URL belum diatur', timeout: 30000 };

async function fixture(t) {
  const schema = 'inventory_test_' + randomUUID().replaceAll('-', '');
  const dbUrl = new URL(url);
  dbUrl.searchParams.set('options', '-c search_path=' + schema);
  const pool = new Pool({ connectionString: dbUrl.toString(), max: 3, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const a = await pool.connect();
  const b = await pool.connect();
  t.after(async () => {
    try {
      await a.query('ROLLBACK');
      await b.query('ROLLBACK');
      await a.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      a.release();
      b.release();
      await pool.end();
    }
  });

  // All clients, including the stock writer, share this isolated search_path.
  await a.query(`CREATE SCHEMA ${schema}`);
  assert.equal((await a.query('SELECT current_schema() AS name')).rows[0].name, schema);
  await a.query(`
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE partners (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users);
    CREATE TYPE booking_status_enum AS ENUM ('unpaid','paid','confirmed','completed','cancelled','refunded');
    CREATE TABLE bookings (id uuid PRIMARY KEY, status booking_status_enum, expires_at timestamptz NOT NULL);
    CREATE TABLE booking_items (booking_id uuid REFERENCES bookings, item_type varchar(50) NOT NULL,
      item_reference_id uuid NOT NULL, visit_date date NOT NULL, quantity int NOT NULL CHECK (quantity > 0));
    CREATE TABLE destination_tickets (id uuid PRIMARY KEY, daily_quota int, is_active boolean, day_type varchar(20));
    CREATE TABLE accommodations (id uuid PRIMARY KEY);
    CREATE TABLE accommodation_rooms (id uuid PRIMARY KEY, accommodation_id uuid REFERENCES accommodations, total_stock int);
    CREATE TABLE transport_services (id uuid PRIMARY KEY, partner_id uuid NOT NULL REFERENCES partners,
      rental_scheme varchar(50) NOT NULL, capacity_passengers int, price_per_day numeric(12,2));
  `);
  await a.query(migration('up'));
  await a.query("INSERT INTO destination_tickets VALUES ($1, 3, true, 'weekday')", [ticket.ticket_id]);
  const hotel = randomUUID();
  await a.query('INSERT INTO accommodations VALUES ($1)', [hotel]);
  await a.query('INSERT INTO accommodation_rooms VALUES ($1, $2, 2)', [room.room_id, hotel]);
  const owner = randomUUID();
  const other = randomUUID();
  const partner = randomUUID();
  await a.query('INSERT INTO users VALUES ($1), ($2)', [owner, other]);
  await a.query('INSERT INTO partners VALUES ($1, $2), ($3, $4)', [partner, owner, randomUUID(), other]);
  await a.query('INSERT INTO transport_services VALUES ($1, $2, $3, 12, 500000)', [car.transport_id, partner, car.rental_scheme]);
  const manager = new TransportInventoryStockService(pool);
  const record = (date, units, active = true) => manager.setDailyStock(owner, car.transport_id, date, units, active);
  return { a, b, hotel, pool, manager, owner, other, record };
}

// The test caller supplies the writes and transaction boundary.
async function persist(tx, lines, status = 'unpaid', ttl = '15 minutes') {
  const id = randomUUID();
  await tx.query('INSERT INTO bookings VALUES ($1, $2, statement_timestamp() + $3::interval)', [id, status, ttl]);
  for (const line of lines) {
    await tx.query('INSERT INTO booking_items VALUES ($1,$2,$3,$4,$5)',
      [id, line.item_type, line.item_reference_id, line.visit_date, line.quantity]);
  }
}

async function waitForLock(holder, waiter) {
  const until = Date.now() + 5000;
  do {
    const { rows } = await holder.query('SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked', [waiter.processID]);
    if (rows[0].blocked) return;
    await delay(20);
  } while (Date.now() < until);
  assert.fail('Tidak ada bukti transaksi kedua menunggu lock transaksi pertama');
}

test('PostgreSQL: transaksi gagal dan repeatable read ditolak tanpa mengambil alih rollback', options, async t => {
  const { a } = await fixture(t);
  await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await assert.rejects(service().validateAndReserve(a, [ticket]), { code: 'INVENTORY_TRANSACTION_REQUIRED' });
  assert.equal(a.getTransactionStatus(), 'T');
  await a.query('ROLLBACK');
  await a.query('BEGIN');
  await assert.rejects(a.query('SELECT 1 / 0'), { code: '22012' });
  // pg rejects on ErrorResponse, but getTransactionStatus changes on ReadyForQuery.
  const deadline = Date.now() + 3000;
  while (a.getTransactionStatus() !== 'E' && Date.now() < deadline) await delay(5);
  assert.equal(a.getTransactionStatus(), 'E');
  await assert.rejects(service().validateAndReserve(a, [ticket]), { code: 'INVENTORY_TRANSACTION_REQUIRED' });
  assert.equal(a.getTransactionStatus(), 'E');
  await a.query('ROLLBACK');
});

test('PostgreSQL: penggunaan terpisah untuk jenis, UUID dan tanggal pada skema dasar', options, async t => {
  const { a, hotel } = await fixture(t);
  await a.query('BEGIN');
  await a.query('INSERT INTO accommodation_rooms VALUES ($1, $2, 2)', [ticket.ticket_id, hotel]);
  const other = { ...room, room_id: ticket.ticket_id };
  const firstNight = { ...room, check_out: '2099-06-02' };
  const secondNight = { ...other, check_in: '2099-06-02' };
  const inventory = service();
  const first = await inventory.validateAndReserve(a, [firstNight, secondNight, ticket]);
  await persist(a, first.items, 'unpaid');
  const remaining = await inventory.validateAndReserve(a, [
    { ...firstNight, room_id: other.room_id }, { ...secondNight, room_id: room.room_id },
  ]);
  assert.equal(remaining.items.length, 2);
  for (const item of [firstNight, secondNight, ticket]) {
    await assert.rejects(inventory.validateAndReserve(a, [item]), { code: 'INSUFFICIENT_INVENTORY' });
  }
  await assert.rejects(inventory.validateAndReserve(a, [car]), { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
});

test('PostgreSQL: status dan kedaluwarsa menentukan sisa kuota', options, async t => {
  const { a } = await fixture(t);
  await assert.rejects(service().validateAndReserve(a, [ticket]), { code: 'INVENTORY_TRANSACTION_REQUIRED' });
  await a.query('BEGIN');
  const { items } = await service().validateAndReserve(a, [ticket]);
  for (const status of ['cancelled', 'refunded']) await persist(a, items, status);
  await persist(a, items, 'unpaid', '-1 minute');
  await service().validateAndReserve(a, [ticket]);
  for (const status of ['paid', 'confirmed', 'completed', 'unpaid']) {
    await a.query('SAVEPOINT reservation');
    await persist(a, items, status, status === 'unpaid' ? '15 minutes' : '-1 minute');
    await assert.rejects(service().validateAndReserve(a, [ticket]), { code: 'INSUFFICIENT_INVENTORY' });
    await a.query('ROLLBACK TO reservation');
  }
});

test('PostgreSQL: kuota terpisah per tanggal dan batas akhir dua periode tidak ikut dipesan', options, async t => {
  const { a, record } = await fixture(t);
  for (const date of [car.start_date, '2099-06-02', car.end_date]) await record(date, 1);
  await a.query('BEGIN');
  const { items } = await service().validateAndReserve(a, [ticket, room, car]);
  await persist(a, items, 'unpaid');
  const next = [
    { ...ticket, visit_date: '2099-06-02' },
    { ...room, check_in: room.check_out, check_out: '2099-06-04' },
    { ...car, start_date: car.end_date, end_date: '2099-06-04' },
  ];
  const free = await service().validateAndReserve(a, next);
  assert.deepEqual(free.items.map(i => i.visit_date), ['2099-06-02', '2099-06-03', '2099-06-03']);
  for (const line of [room, car]) {
    await assert.rejects(service().validateAndReserve(a, [line]), { code: 'INSUFFICIENT_INVENTORY' });
  }
});

test('PostgreSQL: stok kotor dikurangi sekali untuk tiap tanggal yang beririsan', options, async t => {
  const { a } = await fixture(t);
  await a.query('BEGIN');
  await a.query('UPDATE accommodation_rooms SET total_stock = 3');
  const one = { ...room, quantity: 1 };
  const existing = await service().validateAndReserve(a, [one]);
  await persist(a, existing.items, 'paid');
  await persist(a, existing.items, 'unpaid', '-1 minute');
  const overlap = { ...one, check_in: '2099-06-02', check_out: '2099-06-04' };
  const result = await service().validateAndReserve(a, [one, overlap]);
  assert.deepEqual(result.items.map(i => i.quantity), [1, 2, 1]);
  await assert.rejects(service().validateAndReserve(a, [room, overlap]), err =>
    err.code === 'INSUFFICIENT_INVENTORY' && err.details.visit_date === overlap.check_in &&
    err.details.quantity === 3 && err.details.available === 2);
  assert.equal((await a.query('SELECT total_stock FROM accommodation_rooms')).rows[0].total_stock, 3);
});

test('PostgreSQL: rollback eksternal membatalkan kelima baris dan melepas lock', options, async t => {
  const { a, b, record } = await fixture(t);
  await record(car.start_date, 1);
  await record('2099-06-02', 1);
  const request = [ticket, room, car];
  await a.query('BEGIN');
  const { items } = await service().validateAndReserve(a, request);
  await persist(a, items);
  assert.equal((await a.query('SELECT * FROM booking_items')).rowCount, 5);
  await a.query('ROLLBACK');
  await b.query('BEGIN');
  for (const sql of ['SELECT * FROM bookings', 'SELECT * FROM booking_items']) {
    assert.equal((await b.query(sql)).rowCount, 0);
  }
  await service().validateAndReserve(b, request);
  await persist(b, items, 'confirmed');
  for (const line of [ticket, room, car]) {
    await assert.rejects(service().validateAndReserve(b, [line]), { code: 'INSUFFICIENT_INVENTORY' });
  }
});

test('PostgreSQL: tarif harian tidak boleh menggantikan price_unit eksplisit atau slot per rute', options, async t => {
  const { a, record } = await fixture(t);
  await record(car.start_date, 1);
  await record('2099-06-02', 1);
  await a.query('BEGIN');
  await a.query("UPDATE transport_services SET rental_scheme = 'per_route'");
  await assert.rejects(service().validateAndReserve(a, [{ ...car, rental_scheme: 'per_route' }]),
    { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
  await a.query("UPDATE transport_services SET rental_scheme = 'with_driver', price_per_day = NULL");
  await assert.rejects(service().validateAndReserve(a, [car]), { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
  await a.query('ALTER TABLE transport_services ADD COLUMN price_unit text');
  for (const unit of ['per_trip', 'per_hour', null]) {
    await a.query('UPDATE transport_services SET price_per_day = 500000, price_unit = $1', [unit]);
    await assert.rejects(service().validateAndReserve(a, [car]), { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
  }
  await a.query("UPDATE transport_services SET price_unit = 'per_day'");
  await service().validateAndReserve(a, [car]);
});

test('PostgreSQL: ID penginapan tidak dapat menggantikan ID kamar', options, async t => {
  const { a, hotel } = await fixture(t);
  await a.query('BEGIN');
  await assert.rejects(service().validateAndReserve(a, [{ ...room, room_id: hotel }]), { code: 'INVENTORY_NOT_FOUND' });
});

test('PostgreSQL: migration down dan up tidak mengisi stok, kapasitas penumpang dan rekomendasi diabaikan', options, async t => {
  const { a, record } = await fixture(t);
  await a.query(migration('down'));
  await a.query('BEGIN');
  await assert.rejects(service().validateAndReserve(a, [car]), { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
  await a.query('ROLLBACK');
  await a.query(migration('up'));
  assert.equal((await a.query('SELECT * FROM transport_inventory_daily')).rowCount, 0);
  await a.query('ALTER TABLE transport_services ADD COLUMN available_units int, ADD COLUMN is_active boolean');
  await a.query('UPDATE transport_services SET available_units = 50, is_active = true');
  await record(car.start_date, 1);
  await a.query('BEGIN');
  await assert.rejects(service().validateAndReserve(a, [ticket, room, car]), error =>
    error.code === 'TRANSPORT_STOCK_UNAVAILABLE' && error.details.visit_date === '2099-06-02');
  await a.query('UPDATE transport_services SET is_active = false');
  await assert.rejects(service().validateAndReserve(a, [car]), { code: 'INVENTORY_INACTIVE' });
});

test('PostgreSQL: tanggal nonaktif, nol dan kapasitas berbeda per hari', options, async t => {
  const { a, record } = await fixture(t);
  await record(car.start_date, 4);
  for (const [units, active, code] of [
    [2, false, 'INVENTORY_INACTIVE'], [0, true, 'INSUFFICIENT_INVENTORY'], [1, true, 'INSUFFICIENT_INVENTORY'],
  ]) {
    await record('2099-06-02', units, active);
    await a.query('BEGIN');
    await assert.rejects(service().validateAndReserve(a, [{ ...car, quantity: 2 }]), error =>
      error.code === code && error.details.visit_date === '2099-06-02' && (!active || error.details.available === units));
    await a.query('ROLLBACK');
  }
  await record('2099-06-02', 2);
  await a.query('BEGIN');
  const result = await service().validateAndReserve(a, [{ ...car, quantity: 2 }]);
  assert.equal(result.items.length, 2);
  await persist(a, [result.items[1]], 'confirmed');
  await service().validateAndReserve(a, [{ ...car, end_date: '2099-06-02', quantity: 4 }]);
  await assert.rejects(service().validateAndReserve(a, [car]), error =>
    error.code === 'INSUFFICIENT_INVENTORY' && error.details.visit_date === '2099-06-02');
});

test('PostgreSQL: hanya pemilik dapat membuat dan mengubah stok, audit tersimpan', options, async t => {
  const { a, owner, other, record, manager } = await fixture(t);
  const forbidden = () => manager.setDailyStock(other, car.transport_id, car.start_date, 99, true);
  await assert.rejects(forbidden(), { code: 'TRANSPORT_STOCK_FORBIDDEN' });
  const created = await record(car.start_date, 2);
  assert.equal(created.updated_by_user_id, owner);
  assert.equal(created.service_date, car.start_date);
  assert.ok(created.updated_at instanceof Date);
  const updated = await record(car.start_date, 3);
  assert.ok(updated.updated_at >= created.updated_at);
  await assert.rejects(forbidden(), { code: 'TRANSPORT_STOCK_FORBIDDEN' });
  const { rows } = await a.query('SELECT total_units, updated_by_user_id FROM transport_inventory_daily');
  assert.deepEqual(rows, [{ total_units: 3, updated_by_user_id: owner }]);
  await assert.rejects(a.query('DELETE FROM transport_services WHERE id = $1', [car.transport_id]), { code: '23503' });
});

test('PostgreSQL: batas penurunan mengikuti status booking serta tanggal layanan', options, async t => {
  const { a, record } = await fixture(t);
  const line = { item_type: 'transport', item_reference_id: car.transport_id, visit_date: car.start_date, quantity: 1 };
  await record(car.start_date, 6);
  for (const status of ['cancelled', 'refunded']) await persist(a, [line], status);
  await persist(a, [line], 'unpaid', '-1 minute');
  for (const status of ['unpaid', 'paid', 'confirmed', 'completed']) await persist(a, [line], status);
  await record('2099-06-02', 0, false);
  await record(car.start_date, 4);
  for (const [units, active] of [[3, true], [4, false]]) {
    await assert.rejects(record(car.start_date, units, active), error =>
      error.code === 'TRANSPORT_STOCK_IN_USE' && error.details.used === 4);
  }
  const { rows } = await a.query('SELECT total_units, is_active FROM transport_inventory_daily WHERE service_date = $1', [car.start_date]);
  assert.deepEqual(rows, [{ total_units: 4, is_active: true }]);
});

test('PostgreSQL: perubahan kapasitas menunggu checkout dan melihat commit pemegang lock', options, async t => {
  const { a, pool, record } = await fixture(t);
  await record(car.start_date, 2);
  await a.query('BEGIN');
  const { items } = await service().validateAndReserve(a, [{ ...car, end_date: '2099-06-02', quantity: 2 }]);
  await persist(a, items);
  const acquired = new Promise(resolve => pool.once('acquire', resolve));
  const outcome = record(car.start_date, 1).then(() => null, error => error);
  await waitForLock(a, await acquired);
  await a.query('COMMIT');
  assert.equal((await outcome)?.code, 'TRANSPORT_STOCK_IN_USE');
  assert.equal((await a.query('SELECT total_units FROM transport_inventory_daily')).rows[0].total_units, 2);
});

test('PostgreSQL: tiket tidak aktif, kuota nol dan kamar habis pada malam kedua', options, async t => {
  const { a } = await fixture(t);
  await a.query('BEGIN');
  await a.query('UPDATE destination_tickets SET is_active = false');
  await assert.rejects(service().validateAndReserve(a, [ticket]), { code: 'INVENTORY_INACTIVE' });
  await a.query('UPDATE destination_tickets SET is_active = true, daily_quota = 0');
  await assert.rejects(service().validateAndReserve(a, [ticket]), { code: 'INSUFFICIENT_INVENTORY' });
  await persist(a, [{ item_type: 'accommodation', item_reference_id: room.room_id, visit_date: '2099-06-02', quantity: 2 }]);
  await assert.rejects(service().validateAndReserve(a, [room]), e =>
    e.code === 'INSUFFICIENT_INVENTORY' && e.details.visit_date === '2099-06-02');
});

for (const [isolation, line, overlapping] of [
  ['READ COMMITTED', ticket, ticket],
  ['SERIALIZABLE', ticket, ticket],
  ['READ COMMITTED', room, { ...room, check_in: '2099-06-02', check_out: '2099-06-04' }],
  ['READ COMMITTED', car, { ...car, start_date: '2099-06-02', end_date: '2099-06-04' }],
]) {
  test('PostgreSQL: dua transaksi memperebutkan ' + line.item_type + ' pada ' + isolation, options, async t => {
    const { a, b, record } = await fixture(t);
    if (line.item_type === 'transport') {
      for (const date of [car.start_date, '2099-06-02', car.end_date]) await record(date, 1);
    }
    for (const tx of [a, b]) await tx.query('BEGIN ISOLATION LEVEL ' + isolation);
    const first = await service().validateAndReserve(a, [line]);
    await persist(a, first.items);
    const contender = (async () => {
      const second = await service().validateAndReserve(b, [overlapping]);
      await persist(b, second.items);
      await b.query('COMMIT');
    })();
    // Observe failure immediately, including unexpected failures before the lock wait.
    const outcome = contender.then(() => null, error => error);
    await waitForLock(a, b);
    await a.query('COMMIT');
    const error = await outcome;
    assert.equal(error?.code, isolation === 'SERIALIZABLE' ? '40001' : 'INSUFFICIENT_INVENTORY');
    await b.query('ROLLBACK');
    assert.equal((await a.query('SELECT SUM(quantity)::int AS sold FROM booking_items')).rows[0].sold,
      line.quantity * first.items.length);
    await b.query('BEGIN');
    await assert.rejects(service().validateAndReserve(b, [overlapping]), { code: 'INSUFFICIENT_INVENTORY' });
  });
}
