const test = require('node:test');
const assert = require('node:assert/strict');
const { CheckoutService } = require('../dist/checkout/checkout.service');
const { validateCheckout } = require('../dist/checkout/checkout.dto');

const request = {
  idempotency_key: 'checkout-test-001',
  items: [{ type: 'ticket', itemId: '123e4567-e89b-42d3-a456-426614174000', quantity: 2, visitDate: '2027-02-10' }],
};
const userId = '123e4567-e89b-42d3-a456-426614174001';

function harness({ existing = false, existingAfterLock = false, failValidation = false } = {}) {
  const queries = [];
  const releases = [];
  const pool = {
    query: async () => ({ rows: existing ? [{ checkout_id: 'prior', status: 'unpaid' }] : [] }),
    connect: async () => ({
      query: async (sql) => {
        queries.push(sql.trim().split(/\s+/).slice(0, 3).join(' '));
        if (sql.includes('INSERT INTO bookings')) return { rows: [{ checkout_id: 'new', booking_code: 'NG-TEST', status: 'unpaid', expires_at: '2027-02-10T12:00:00.000Z' }] };
        if (sql.includes('SELECT id::text AS checkout_id')) return { rowCount: existingAfterLock ? 1 : 0, rows: existingAfterLock ? [{ checkout_id: 'prior', status: 'unpaid' }] : [] };
        if (sql.includes('INSERT INTO booking_items') && failValidation) throw new Error('write failed');
        return { rowCount: 0, rows: [] };
      },
      release() { queries.push('RELEASE'); },
    }),
  };
  const locks = {
    acquire: async () => ({ reservationId: 'hold', lockTokens: [{ key: 'k', lockToken: 't' }], expiresAt: '2027-02-10T12:00:00.000Z' }),
    release: async (...args) => releases.push(args),
    confirm: async () => {},
  };
  const inventory = { validateAndReserve: async () => ({ success: true, items: request.items }) };
  return { service: new CheckoutService(pool, inventory, locks), queries, releases };
}

test('rejects invalid payload dates and quantities', () => {
  assert.throws(() => validateCheckout({ ...request, items: [{ ...request.items[0], visitDate: '2027-02-30' }] }));
  assert.throws(() => validateCheckout({ ...request, items: [{ ...request.items[0], quantity: 0 }] }));
});

test('stores all item rows in one transaction and returns unpaid checkout', async () => {
  const { service, queries } = harness();
  const result = await service.reserve(userId, request);
  assert.equal(result.checkout_id, 'new');
  assert.equal(result.payment_ready, false);
  assert.ok(queries.includes('BEGIN'));
  assert.ok(queries.includes('COMMIT'));
});

test('rolls back and releases acquired locks after a database write failure', async () => {
  const { service, queries, releases } = harness({ failValidation: true });
  await assert.rejects(service.reserve(userId, request), /write failed/);
  assert.ok(queries.includes('ROLLBACK'));
  assert.equal(releases.length, 1);
});

test('rolls back the complete cart when inventory validation rejects one item', async () => {
  const { service, queries, releases } = harness();
  service.inventory.validateAndReserve = async () => { throw Object.assign(new Error('room unavailable'), { statusCode: 409 }); };
  await assert.rejects(service.reserve(userId, request), /room unavailable/);
  assert.ok(queries.includes('ROLLBACK'));
  assert.equal(releases.length, 1);
});

test('lock failure stops before opening a database transaction', async () => {
  const { service, queries } = harness();
  service.locks.acquire = async () => { throw new Error('lock unavailable'); };
  await assert.rejects(service.reserve(userId, request), /lock unavailable/);
  assert.equal(queries.length, 0);
});

test('releases redundant lock if a concurrent request already created the checkout', async () => {
  const { service, releases } = harness({ existingAfterLock: true });
  const result = await service.reserve(userId, request);
  assert.equal(result.idempotent, true);
  assert.equal(releases.length, 1);
});
