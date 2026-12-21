const test = require('node:test');
const assert = require('node:assert/strict');
process.env.CHECKOUT_LOCK_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
const { CheckoutService } = require('../dist/checkout/checkout.service');
const { LockTokenCrypto } = require('../dist/checkout/lock-token-crypto');
const { validateCheckout } = require('../dist/checkout/checkout.dto');
const { CheckoutController } = require('../dist/checkout/checkout.controller');

const userId = '123e4567-e89b-42d3-a456-426614174001';
const item = { type: 'ticket', itemId: '123e4567-e89b-42d3-a456-426614174000', quantity: 2, visitDate: '2099-02-10' };
const request = { idempotency_key: 'checkout-test-001', items: [item] };
const multiItems = [
  item,
  { type: 'accommodation', itemId: '123e4567-e89b-42d3-a456-426614174002', quantity: 1, checkInDate: '2099-02-10', checkOutDate: '2099-02-12' },
  { type: 'transport', itemId: '123e4567-e89b-42d3-a456-426614174003', quantity: 1, startDate: '2099-02-10', duration: 2, priceUnit: 'per_day' },
];

function harness({ validation, failItemInsert = false, failCommit = false, releaseFails = false, lockFails = false } = {}) {
  const rows = new Map(); const lines = new Map(); const compensation = new Map();
  const logs = []; const lockCalls = []; const releases = []; const calls = { acquire: 0, confirm: 0 };
  let sessionHeld = false; const waiters = [];
  const pool = {
    query: async (sql, params = []) => {
      if (sql.includes('checkout_lock_compensations')) {
        if (sql.startsWith('INSERT')) compensation.set(params[0], { id: 1, reservation_id: params[0], lock_tokens_encrypted: params[2] });
        if (sql.startsWith('WITH due')) return { rows: [...compensation.values()], rowCount: compensation.size };
        if (sql.startsWith('DELETE')) for (const [key, value] of compensation) if (value.id === params[0]) compensation.delete(key);
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    connect: async () => {
      let ownsLock = false; let staged; let stagedLines = [];
      return {
        query: async (sql, params = []) => {
          if (sql.includes('pg_advisory_lock(')) {
            if (sessionHeld) await new Promise((resolve) => waiters.push(resolve)); else sessionHeld = true;
            ownsLock = true; return { rows: [] };
          }
          if (sql.includes('pg_advisory_unlock(')) {
            if (ownsLock) { ownsLock = false; const next = waiters.shift(); if (next) next(); else sessionHeld = false; }
            return { rows: [{ pg_advisory_unlock: true }] };
          }
          if (sql === 'BEGIN') return { rows: [] };
          if (sql === 'ROLLBACK') { staged = undefined; stagedLines = []; return { rows: [] }; }
          if (sql === 'COMMIT') {
            if (failCommit) throw new Error('commit failed');
            if (staged) { rows.set(`${staged.user_id}:${staged.idempotency_key}`, staged); rows.set(staged.checkout_id, staged); lines.set(staged.checkout_id, stagedLines); }
            return { rows: [] };
          }
          if (sql.includes('INSERT INTO bookings')) {
            staged = { checkout_id: '123e4567-e89b-42d3-a456-426614174009', booking_code: 'NG-TEST', status: 'unpaid', expires_at: params[2], user_id: params[1], idempotency_key: params[3], request_fingerprint: params[4], reservation_id: params[5], inventory_reservation_status: 'locked', lock_tokens_encrypted: params[6] };
            return { rows: [{ checkout_id: staged.checkout_id }] };
          }
          if (sql.includes('INSERT INTO booking_items')) {
            if (failItemInsert) throw new Error('item insert failed');
            stagedLines.push(JSON.parse(params[5])); return { rows: [] };
          }
          if (sql.includes('FROM bookings WHERE user_id')) return { rows: rows.has(`${params[0]}:${params[1]}`) ? [rows.get(`${params[0]}:${params[1]}`)] : [] };
          if (sql.includes('FROM bookings WHERE id =')) return { rows: rows.has(params[0]) ? [rows.get(params[0])] : [] };
          if (sql.includes('FROM booking_items')) return { rows: (lines.get(params[0]) || []).map((checkout_details) => ({ checkout_details })) };
          if (sql.includes('UPDATE bookings')) {
            const stored = rows.get(params[0]); if (stored) stored.inventory_reservation_status = params[1];
            return { rows: [] };
          }
          return { rows: [], rowCount: 0 };
        },
        release() {},
      };
    },
  };
  const locks = {
    acquire: async (_user, items) => {
      calls.acquire += 1; lockCalls.push(items);
      if (lockFails) throw Object.assign(new Error('unavailable'), { statusCode: 409 });
      return { reservationId: 'reservation-test', lockTokens: [{ key: 'secret-key', lockToken: 'secret-token' }], expiresAt: '2099-02-10T12:00:00.000Z' };
    },
    release: async (...args) => { releases.push(args); if (releaseFails) throw new Error('release failed'); },
    confirm: async () => { calls.confirm += 1; },
  };
  const inventory = { validateAndReserve: validation || (async (_tx, items) => ({ success: true, items })) };
  const service = new CheckoutService(pool, inventory, locks, new LockTokenCrypto());
  service.logger = { error: (line) => logs.push(JSON.parse(line)) };
  return { service, pool, rows, lines, compensation, logs, lockCalls, releases, calls, locks };
}

test('validates each checkout shape, exact UUIDs, limits, and rejects unknown properties', () => {
  assert.equal(validateCheckout({ idempotency_key: 'checkout-test-001', items: multiItems }).items.length, 3);
  for (const bad of [
    { ...request, user_id: userId },
    { ...request, items: [{ ...item, itemId: '------------------------------------' }] },
    { ...request, items: [{ ...item, quantity: 501 }] },
    { ...request, items: [{ ...item, visitDate: '2099-02-30' }] },
    { ...request, items: [{ type: 'accommodation', itemId: item.itemId, quantity: 1, checkInDate: '2099-02-12', checkOutDate: '2099-02-10' }] },
    { ...request, items: [{ type: 'transport', itemId: item.itemId, quantity: 1, startDate: '2099-02-10', duration: 366, priceUnit: 'per_day' }] },
  ]) assert.throws(() => validateCheckout(bad));
});

test('controller rejects missing authentication and service rejects malformed authenticated IDs', async () => {
  const h = harness(); const controller = new CheckoutController(h.service);
  assert.throws(() => controller.reserve({}, request), { status: 401 });
  await assert.rejects(h.service.reserve('not-a-uuid', request), { status: 400 });
});

test('stores mixed ticket, accommodation, and transport lines atomically', async () => {
  const h = harness(); const result = await h.service.reserve(userId, { ...request, items: multiItems });
  assert.equal(result.status, 'unpaid'); assert.equal(result.payment_ready, false); assert.equal(result.items.length, 3);
  assert.equal(h.lines.get(result.checkout_id).length, 3);
});

test('rejects incomplete or changed inventory results and releases the whole lock', async () => {
  for (const result of [
    { success: true, items: [] },
    { success: true, items: [{ ...item, quantity: 1 }] },
  ]) {
    const h = harness({ validation: async () => result });
    await assert.rejects(h.service.reserve(userId, request));
    assert.equal(h.releases.length, 1);
  }
});

test('inventory failure after validation starts rolls back all database writes and releases lock', async () => {
  const h = harness({ validation: async () => { throw Object.assign(new Error('unavailable'), { statusCode: 409 }); } });
  await assert.rejects(h.service.reserve(userId, request));
  assert.equal(h.rows.size, 0); assert.equal(h.releases.length, 1);
});

test('booking item insert and commit failures roll back and compensate', async () => {
  for (const option of [{ failItemInsert: true }, { failCommit: true }]) {
    const h = harness(option); await assert.rejects(h.service.reserve(userId, request));
    assert.equal(h.rows.size, 0); assert.equal(h.releases.length, 1);
  }
});

test('database connection failure does not acquire an inventory lock', async () => {
  const h = harness(); h.pool.connect = async () => { throw new Error('connection failed'); };
  await assert.rejects(h.service.reserve(userId, request), { status: 503 });
  assert.equal(h.calls.acquire, 0);
});

test('lock failure stops before opening a transaction', async () => {
  const h = harness({ lockFails: true });
  await assert.rejects(h.service.reserve(userId, request), { status: 409 });
  assert.equal(h.calls.acquire, 1); assert.equal(h.releases.length, 0);
});

test('same idempotency key reuses persisted response without acquiring another lock', async () => {
  const h = harness(); const first = await h.service.reserve(userId, request); const second = await h.service.reserve(userId, request);
  assert.equal(first.checkout_id, second.checkout_id); assert.equal(first.reservation_id, second.reservation_id);
  assert.deepEqual(first.items, second.items); assert.equal(second.idempotent, true); assert.equal(h.calls.acquire, 1);
  const { idempotent: _firstRetryFlag, ...firstStable } = first;
  const { idempotent: _secondRetryFlag, ...secondStable } = second;
  assert.deepEqual(secondStable, firstStable);
});

test('same idempotency key with different payload is rejected before inventory locking', async () => {
  const h = harness(); await h.service.reserve(userId, request);
  await assert.rejects(h.service.reserve(userId, { ...request, items: [{ ...item, quantity: 3 }] }), { status: 409 });
  assert.equal(h.calls.acquire, 1);
});

test('concurrent matching keys serialize before external lock acquisition', async () => {
  const h = harness(); let allowValidation; let entered;
  const gate = new Promise((resolve) => { allowValidation = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  h.service.inventory.validateAndReserve = async (_tx, items) => { entered(); await gate; return { success: true, items }; };
  const firstPromise = h.service.reserve(userId, request); await started;
  const secondPromise = h.service.reserve(userId, request); allowValidation();
  const [first, second] = await Promise.all([firstPromise, secondPromise]);
  assert.equal(first.checkout_id, second.checkout_id); assert.equal(h.calls.acquire, 1);
});

test('release failure is logged and queued with encrypted tokens for retry', async () => {
  const h = harness({ failItemInsert: true, releaseFails: true }); await assert.rejects(h.service.reserve(userId, request));
  assert.ok(h.logs.some((line) => line.event === 'checkout_lock_compensation_failed'));
  const queued = h.compensation.get('reservation-test'); assert.ok(queued);
  assert.equal(queued.lock_tokens_encrypted.includes('secret-token'), false);
  h.locks.release = async () => {};
  assert.equal(await h.service.retryPendingCompensations(), 1);
  assert.equal(h.compensation.size, 0);
});

test('reservation lifecycle confirms once and expired holds cannot be confirmed', async () => {
  const h = harness(); const result = await h.service.reserve(userId, request);
  const confirmed = await h.service.confirmInventoryReservation(result.checkout_id);
  assert.equal(confirmed.reservation_status, 'confirmed'); assert.equal(h.calls.confirm, 1);
  const expired = harness({}); const past = '2001-02-10T12:00:00.000Z';
  expired.locks.acquire = async () => ({ reservationId: 'old', lockTokens: [{ key: 'k', lockToken: 't' }], expiresAt: past });
  await assert.rejects(expired.service.reserve(userId, request)); assert.equal(expired.releases.length, 1);
});

test('reservation lifecycle can release a live hold without exposing tokens', async () => {
  const h = harness(); const result = await h.service.reserve(userId, request);
  const released = await h.service.releaseInventoryReservation(result.checkout_id);
  assert.equal(released.reservation_status, 'released');
  assert.equal(JSON.stringify(released).includes('secret-token'), false);
});
