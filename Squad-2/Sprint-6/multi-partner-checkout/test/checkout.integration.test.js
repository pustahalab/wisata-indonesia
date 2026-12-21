const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const path = require('node:path');
process.env.NODE_PATH = path.resolve(__dirname, '../../production-api/node_modules');
process.env.CHECKOUT_LOCK_TOKEN_KEY = Buffer.alloc(32, 9).toString('base64');
require('node:module').Module._initPaths();
const { Pool } = require('pg');
const { CheckoutService } = require('../dist/checkout/checkout.service');
const { LockTokenCrypto } = require('../dist/checkout/lock-token-crypto');
const { InventoryValidationService } = require('../../production-api/dist/inventory/inventory-validation.service');
const { TicketInventoryRepository } = require('../../production-api/dist/inventory/ticket-inventory.repository');
const { AccommodationInventoryRepository } = require('../../production-api/dist/inventory/accommodation-inventory.repository');
const { TransportInventoryRepository } = require('../../production-api/dist/inventory/transport-inventory.repository');

const url = process.env.CHECKOUT_TEST_DATABASE_URL;
const options = { skip: url ? false : 'CHECKOUT_TEST_DATABASE_URL belum diatur', timeout: 30000 };
const migration = name => readFileSync(join(__dirname, '../migrations', name), 'utf8');
const inventoryMigration = name => readFileSync(join(__dirname, '../../production-api/migrations', name), 'utf8');

async function fixture(t) {
  const schema = 'checkout_test_' + randomUUID().replaceAll('-', '');
  const dbUrl = new URL(url);
  dbUrl.searchParams.set('options', '-c search_path=' + schema);
  const db = new Pool({ connectionString: dbUrl.toString(), max: 8, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const setup = await db.connect();
  t.after(async () => {
    try { await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { await db.end(); }
  });
  await setup.query(`CREATE SCHEMA ${schema}`);
  await setup.query(`
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE accommodations (id uuid PRIMARY KEY);
    CREATE TABLE destination_tickets (id uuid PRIMARY KEY, daily_quota integer NOT NULL, is_active boolean NOT NULL, day_type text NOT NULL);
    CREATE TABLE accommodation_rooms (id uuid PRIMARY KEY, accommodation_id uuid NOT NULL REFERENCES accommodations, total_stock integer NOT NULL);
    CREATE TABLE transport_services (id uuid PRIMARY KEY, rental_scheme text NOT NULL, price_unit text NOT NULL, is_active boolean NOT NULL);
    CREATE TABLE bookings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_code text NOT NULL UNIQUE, user_id uuid NOT NULL REFERENCES users,
      total_amount numeric(12,2) NOT NULL, status text NOT NULL, expires_at timestamptz NOT NULL
    );
    CREATE TABLE booking_items (
      id bigserial PRIMARY KEY, booking_id uuid NOT NULL REFERENCES bookings ON DELETE CASCADE,
      item_type text NOT NULL, item_reference_id uuid NOT NULL, visit_date date NOT NULL,
      quantity integer NOT NULL, price_per_unit numeric(12,2) NOT NULL, subtotal numeric(12,2) NOT NULL
    );
  `);
  await setup.query(migration('001_checkout_idempotency_and_details.sql'));
  await setup.query(inventoryMigration('001_transport_inventory_daily.up.sql'));
  const userId = randomUUID(); const ticketId = randomUUID(); const roomId = randomUUID(); const hotelId = randomUUID(); const transportId = randomUUID();
  await setup.query('INSERT INTO users VALUES ($1)', [userId]);
  await setup.query("INSERT INTO destination_tickets VALUES ($1, 20, true, 'weekday')", [ticketId]);
  await setup.query('INSERT INTO accommodations VALUES ($1)', [hotelId]);
  await setup.query('INSERT INTO accommodation_rooms VALUES ($1, $2, 10)', [roomId, hotelId]);
  await setup.query("INSERT INTO transport_services VALUES ($1, 'with_driver', 'per_day', true)", [transportId]);
  for (const date of ['2099-06-01', '2099-06-02', '2099-06-03']) {
    await setup.query('INSERT INTO transport_inventory_daily (transport_id, service_date, total_units, is_active, updated_by_user_id) VALUES ($1,$2,2,true,$3)', [transportId, date, userId]);
  }
  setup.release();
  let serial = 0;
  const lockState = { expiresAt: '2099-12-31T23:59:00.000Z', failRelease: false };
  const locks = {
    acquire: async () => ({ reservation_id: `test-${++serial}-${randomUUID()}`, lock_tokens: [{ key: 'test', lock_token: 'test-token' }], expires_at: lockState.expiresAt }),
    release: async () => { if (lockState.failRelease) throw new Error('external release failed'); }, confirm: async () => {},
  };
  const inventory = new InventoryValidationService(new TicketInventoryRepository(), new AccommodationInventoryRepository(), new TransportInventoryRepository());
  return { db, userId, ticketId, roomId, transportId, locks, lockState, inventory, service: new CheckoutService(db, inventory, locks, new LockTokenCrypto()) };
}

const ticket = (id, date = '2099-06-01', quantity = 1) => ({ item_type: 'ticket', ticket_id: id, visit_date: date, quantity });
const room = (id, from = '2099-06-01', to = '2099-06-03', quantity = 1) => ({ item_type: 'accommodation', room_id: id, check_in: from, check_out: to, quantity });
const transport = (id, from = '2099-06-01', to = '2099-06-03', quantity = 1) => ({ item_type: 'transport', transport_id: id, rental_scheme: 'with_driver', price_unit: 'per_day', start_date: from, end_date: to, quantity });
const request = (items, key = `integration-${randomUUID()}`) => ({ idempotency_key: key, items });

test('combined checkout atomically validates ticket, room nights, and daily transport', options, async t => {
  const h = await fixture(t);
  const result = await h.service.reserve(h.userId, request([ticket(h.ticketId), room(h.roomId), transport(h.transportId)]));
  assert.equal(result.status, 'unpaid');
  assert.deepEqual(result.items.map(x => `${x.item_type}:${x.visit_date}`), [
    'ticket:2099-06-01', 'accommodation:2099-06-01', 'accommodation:2099-06-02', 'transport:2099-06-01', 'transport:2099-06-02',
  ]);
  const rows = await h.db.query('SELECT status, COUNT(DISTINCT b.id)::int AS bookings, COUNT(bi.id)::int AS details FROM bookings b LEFT JOIN booking_items bi ON bi.booking_id=b.id WHERE b.id=$1 GROUP BY status', [result.checkout_id]);
  assert.deepEqual(rows.rows[0], { status: 'unpaid', bookings: 1, details: 5 });
});

test('idempotency replays the same booking and rejects a changed normalized payload', options, async t => {
  const h = await fixture(t); const key = `idempotency-${randomUUID()}`;
  const first = await h.service.reserve(h.userId, request([ticket(h.ticketId), room(h.roomId)], key));
  const replay = await h.service.reserve(h.userId, request([room(h.roomId), ticket(h.ticketId)], key));
  assert.equal(replay.checkout_id, first.checkout_id); assert.equal(replay.idempotent, true);
  await assert.rejects(h.service.reserve(h.userId, request([ticket(h.ticketId, '2099-06-08')], key)), { status: 409 });
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM bookings')).rows[0].n, 1);
});

test('missing inventory and missing transport day roll back every booking row', options, async t => {
  const h = await fixture(t);
  await assert.rejects(h.service.reserve(h.userId, request([ticket(h.ticketId), room(randomUUID())])));
  await assert.rejects(h.service.reserve(h.userId, request([ticket(h.ticketId), transport(h.transportId, '2099-06-01', '2099-06-05')])));
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM bookings')).rows[0].n, 0);
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM booking_items')).rows[0].n, 0);
});

test('a booking item write failure rolls back the booking and earlier daily details', options, async t => {
  const h = await fixture(t);
  await h.db.query(`
    CREATE FUNCTION fail_room_item() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.item_type = 'accommodation' THEN RAISE EXCEPTION 'fixture booking item failure'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER fail_room_item_before_insert BEFORE INSERT ON booking_items
      FOR EACH ROW EXECUTE FUNCTION fail_room_item();
  `);
  await assert.rejects(h.service.reserve(h.userId, request([ticket(h.ticketId), room(h.roomId)])), { status: 503 });
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM bookings')).rows[0].n, 0);
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM booking_items')).rows[0].n, 0);
});

test('lock expiry during real PostgreSQL booking writes rolls back before commit', options, async t => {
  const h = await fixture(t);
  h.lockState.expiresAt = new Date(Date.now() + 60).toISOString();
  await h.db.query(`
    CREATE FUNCTION delay_checkout_detail() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.12); RETURN NEW; END $$;
    CREATE TRIGGER delay_checkout_detail_before_insert BEFORE INSERT ON booking_items
      FOR EACH ROW EXECUTE FUNCTION delay_checkout_detail();
  `);
  await assert.rejects(h.service.reserve(h.userId, request([ticket(h.ticketId)])), { status: 409 });
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM bookings')).rows[0].n, 0);
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM booking_items')).rows[0].n, 0);
});

test('concurrent checkout cannot oversell a locked ticket quota', options, async t => {
  const h = await fixture(t);
  await h.db.query('UPDATE destination_tickets SET daily_quota=1 WHERE id=$1', [h.ticketId]);
  const outcomes = await Promise.allSettled([
    h.service.reserve(h.userId, request([ticket(h.ticketId)])),
    h.service.reserve(h.userId, request([ticket(h.ticketId)])),
  ]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal((await h.db.query('SELECT COUNT(*)::int AS n FROM bookings')).rows[0].n, 1);
  assert.equal((await h.db.query('SELECT SUM(quantity)::int AS n FROM booking_items')).rows[0].n, 1);
});

test('active unpaid bookings consume stock; cancelled and expired bookings do not', options, async t => {
  const h = await fixture(t); await h.db.query('UPDATE destination_tickets SET daily_quota=1 WHERE id=$1', [h.ticketId]);
  for (const [status, expiry] of [['unpaid', "now() - interval '1 minute'"], ['cancelled', "now() + interval '1 hour'"]]) {
    const booking = await h.db.query(
      `INSERT INTO bookings (booking_code,user_id,total_amount,status,expires_at)
       VALUES ($1,$2,0,$3,${expiry}) RETURNING id`, [`ignored-${randomUUID()}`, h.userId, status],
    );
    await h.db.query(
      `INSERT INTO booking_items (booking_id,item_type,item_reference_id,visit_date,quantity,price_per_unit,subtotal,checkout_details)
       VALUES ($1,'ticket',$2,'2099-06-01',1,0,0,'{}'::jsonb)`, [booking.rows[0].id, h.ticketId],
    );
  }
  const active = await h.service.reserve(h.userId, request([ticket(h.ticketId)]));
  await assert.rejects(h.service.reserve(h.userId, request([ticket(h.ticketId)])), { status: 409 });
  await h.service.releaseInventoryReservation(active.checkout_id);
  const released = await h.db.query('SELECT status, inventory_reservation_status FROM bookings WHERE id=$1', [active.checkout_id]);
  assert.deepEqual(released.rows[0], { status: 'cancelled', inventory_reservation_status: 'released' });
  const next = await h.service.reserve(h.userId, request([ticket(h.ticketId)]));
  assert.ok(next.checkout_id);
});

test('release failure leaves booking unpaid and can be retried into cancelled state', options, async t => {
  const h = await fixture(t);
  const checkout = await h.service.reserve(h.userId, request([ticket(h.ticketId)]));
  h.lockState.failRelease = true;
  await assert.rejects(h.service.releaseInventoryReservation(checkout.checkout_id), { status: 503 });
  let row = await h.db.query('SELECT status, inventory_reservation_status FROM bookings WHERE id=$1', [checkout.checkout_id]);
  assert.deepEqual(row.rows[0], { status: 'unpaid', inventory_reservation_status: 'locked' });
  h.lockState.failRelease = false;
  const released = await h.service.releaseInventoryReservation(checkout.checkout_id);
  assert.equal(released.reservation_status, 'released');
  row = await h.db.query('SELECT status, inventory_reservation_status FROM bookings WHERE id=$1', [checkout.checkout_id]);
  assert.deepEqual(row.rows[0], { status: 'cancelled', inventory_reservation_status: 'released' });
});
