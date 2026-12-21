const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { Pool } = require('pg');
const { service, ticket, room, car } = require('./fixtures');

// Only run against an explicitly supplied disposable database. Never use DATABASE_URL.
const url = process.env.INVENTORY_TEST_DATABASE_URL;
const options = { skip: url ? false : 'INVENTORY_TEST_DATABASE_URL belum diatur', timeout: 30000 };

async function fixture(t) {
  const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const schema = 'inventory_test_' + randomUUID().replaceAll('-', '');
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

  // Isolated subset of Squad 3 Sprint 1 + #28. No shared tables on search_path.
  await a.query(`CREATE SCHEMA ${schema}`);
  for (const tx of [a, b]) await tx.query(`SET search_path TO ${schema}`);
  await a.query(`
    CREATE TYPE booking_status_enum AS ENUM ('unpaid','paid','confirmed','completed','cancelled','refunded');
    CREATE TABLE bookings (id uuid PRIMARY KEY, status booking_status_enum, expires_at timestamptz NOT NULL);
    CREATE TABLE booking_items (booking_id uuid REFERENCES bookings, item_type varchar(50) NOT NULL,
      item_reference_id uuid NOT NULL, visit_date date NOT NULL, quantity int NOT NULL CHECK (quantity > 0));
    CREATE TABLE destination_tickets (id uuid PRIMARY KEY, daily_quota int, is_active boolean, day_type varchar(20));
    CREATE TABLE accommodations (id uuid PRIMARY KEY);
    CREATE TABLE accommodation_rooms (id uuid PRIMARY KEY, accommodation_id uuid REFERENCES accommodations, total_stock int);
    CREATE TABLE transport_services (id uuid PRIMARY KEY, rental_scheme varchar(50), capacity_passengers int,
      available_units int, is_active boolean, price_per_day numeric(12,2));
  `);
  await a.query("INSERT INTO destination_tickets VALUES ($1, 3, true, 'weekday')", [ticket.ticket_id]);
  const hotel = randomUUID();
  await a.query('INSERT INTO accommodations VALUES ($1)', [hotel]);
  await a.query('INSERT INTO accommodation_rooms VALUES ($1, $2, 2)', [room.room_id, hotel]);
  await a.query('INSERT INTO transport_services VALUES ($1, $2, 12, 1, true, 500000)', [car.transport_id, car.rental_scheme]);
  return { a, b, hotel };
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
  await a.query('ALTER TABLE transport_services DROP COLUMN available_units, DROP COLUMN is_active');
  await a.query('INSERT INTO accommodation_rooms VALUES ($1, $2, 2)', [ticket.ticket_id, hotel]);
  const other = { ...room, room_id: ticket.ticket_id };
  const firstNight = { ...room, check_out: '2099-06-02' };
  const secondNight = { ...other, check_in: '2099-06-02' };
  const inventory = service(false);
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
  const { a } = await fixture(t);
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
  const { a, b } = await fixture(t);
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
  const { a } = await fixture(t);
  await a.query('BEGIN');
  await assert.rejects(service(false).validateAndReserve(a, [car]), { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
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

test('PostgreSQL: flag aktif tidak cukup ketika kolom status atau unit fisik hilang', options, async t => {
  const { a } = await fixture(t);
  await a.query('BEGIN');
  for (const sql of [
    'ALTER TABLE transport_services DROP COLUMN available_units',
    'ALTER TABLE transport_services DROP COLUMN is_active',
    'ALTER TABLE transport_services DROP COLUMN available_units, DROP COLUMN is_active',
  ]) {
    await a.query('SAVEPOINT base_catalog');
    await a.query(sql);
    await assert.rejects(service(true).validateAndReserve(a, [car]), { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
    await a.query('ROLLBACK TO base_catalog');
  }
});

for (const [isolation, line, overlapping] of [
  ['READ COMMITTED', ticket, ticket],
  ['SERIALIZABLE', ticket, ticket],
  ['READ COMMITTED', room, { ...room, check_in: '2099-06-02', check_out: '2099-06-04' }],
  ['READ COMMITTED', car, { ...car, start_date: '2099-06-02', end_date: '2099-06-04' }],
]) {
  test('PostgreSQL: dua transaksi memperebutkan ' + line.item_type + ' pada ' + isolation, options, async t => {
    const { a, b } = await fixture(t);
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
