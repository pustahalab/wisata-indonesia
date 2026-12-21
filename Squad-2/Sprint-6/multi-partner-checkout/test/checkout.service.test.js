const test = require('node:test');
const assert = require('node:assert/strict');
process.env.CHECKOUT_LOCK_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
const { CheckoutService } = require('../dist/checkout/checkout.service');
const { LockTokenCrypto } = require('../dist/checkout/lock-token-crypto');
const { validateCheckout } = require('../dist/checkout/checkout.dto');
const { CheckoutController } = require('../dist/checkout/checkout.controller');
const { CheckoutModule } = require('../dist/checkout/checkout.module');
const { INVENTORY_LOCK, INVENTORY_VALIDATION } = require('../dist/contracts/checkout.types');

const userId = '123e4567-e89b-42d3-a456-426614174001';
const ticket = { item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111', quantity: 2, visit_date: '2099-06-01' };
const request = { idempotency_key: 'checkout-test-001', items: [ticket] };
const multiItems = [
  { ...ticket, quantity: 3 },
  { item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222', check_in: '2099-06-01', check_out: '2099-06-03', quantity: 2 },
  { item_type: 'transport', transport_id: 'cccccccc-3333-4333-8333-333333333333', rental_scheme: 'with_driver', price_unit: 'per_day', start_date: '2099-06-01', end_date: '2099-06-03', quantity: 1 },
];

function normalized(items) {
  const days = new Map();
  for (const item of items) {
    const id = item.item_type === 'ticket' ? item.ticket_id : item.item_type === 'accommodation' ? item.room_id : item.transport_id;
    const start = item.item_type === 'ticket' ? item.visit_date : item.item_type === 'accommodation' ? item.check_in : item.start_date;
    const end = item.item_type === 'ticket' ? '2099-06-02' : item.item_type === 'accommodation' ? item.check_out : item.end_date;
    for (let date = start; date < end; date = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
      const key = `${item.item_type}:${id}:${date}`; const prior = days.get(key);
      days.set(key, { item_type: item.item_type, item_reference_id: id, visit_date: date, quantity: (prior?.quantity || 0) + item.quantity,
        ...(item.item_type === 'transport' ? { rental_scheme: item.rental_scheme } : {}) });
    }
  }
  return [...days.values()];
}

function harness({ validation, failItemInsert = false, failCommit = false, ambiguousCommit = false, rollbackFails = false, retryCodes = [], releaseFails = false, lockFails = false, expiresAt = '2099-02-10T12:00:00.000Z' } = {}) {
  const rows = new Map(); const lines = new Map(); const compensation = new Map();
  const logs = []; const lockCalls = []; const releases = []; const destroyed = []; const calls = { acquire: 0, confirm: 0 };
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
          if (sql === 'BEGIN ISOLATION LEVEL SERIALIZABLE') return { rows: [] };
          if (sql.includes('statement_timestamp() AS now')) return { rows: [{ now: new Date() }] };
          if (sql === 'ROLLBACK') { if (rollbackFails) throw new Error('rollback failed'); staged = undefined; stagedLines = []; return { rows: [] }; }
          if (sql === 'COMMIT') {
            if (failCommit) throw new Error('commit failed');
            if (retryCodes.length) throw Object.assign(new Error('serialization failure'), { code: retryCodes.shift() });
            if (staged) { rows.set(`${staged.user_id}:${staged.idempotency_key}`, staged); rows.set(staged.checkout_id, staged); lines.set(staged.checkout_id, stagedLines); }
            if (ambiguousCommit) throw new Error('connection lost after commit');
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
          if (sql.includes('FROM bookings WHERE user_id')) return { rows: rows.has(`${params[0]}:${params[1]}`) ? [{ ...rows.get(`${params[0]}:${params[1]}`) }] : [] };
          if (sql.includes('FROM bookings WHERE id =')) return { rows: rows.has(params[0]) ? [{ ...rows.get(params[0]) }] : [] };
          if (sql.includes('FROM booking_items')) return { rows: (lines.get(params[0]) || []).map((checkout_details) => ({ checkout_details })) };
          if (sql.includes('UPDATE bookings')) {
            const stored = rows.get(params[0]); if (stored) {
              stored.inventory_reservation_status = sql.includes("'expired'") ? 'expired' : params[1];
              if (params[2] === 'release' || sql.includes("status = 'cancelled'")) stored.status = 'cancelled';
            }
            return { rows: [] };
          }
          return { rows: [], rowCount: 0 };
        }, release: (destroy) => destroyed.push(Boolean(destroy)),
      };
    },
  };
  const locks = {
    acquire: async (_user, items) => {
      calls.acquire += 1; lockCalls.push(items);
      if (lockFails) throw Object.assign(new Error('unavailable'), { statusCode: 409 });
      return { reservation_id: 'reservation-test', lock_tokens: [{ key: 'secret-key', lock_token: 'secret-token' }], expires_at: expiresAt };
    },
    release: async (...args) => { releases.push(args); if (releaseFails) throw new Error('release failed'); },
    confirm: async () => { calls.confirm += 1; },
  };
  const inventory = { validateAndReserve: validation || (async (_tx, items) => ({ status: 'validated_and_locked', items: normalized(items) })) };
  const service = new CheckoutService(pool, inventory, locks, new LockTokenCrypto());
  service.logger = { error: (line) => logs.push(JSON.parse(line)) };
  return { service, pool, rows, lines, compensation, logs, lockCalls, releases, destroyed, calls, locks };
}

test('validates ticket, accommodation, and transport snake_case inputs and exact identifiers', () => {
  assert.equal(validateCheckout({ idempotency_key: 'checkout-test-001', items: multiItems }).items.length, 3);
  for (const bad of [
    { ...request, user_id: userId },
    { ...request, items: [{ ...ticket, ticket_id: '------------------------------------' }] },
    { ...request, items: [{ ...ticket, quantity: 0 }] },
    { ...request, items: [{ ...ticket, visit_date: '2099-02-30' }] },
    { ...request, items: [{ item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222', check_in: '2099-06-03', check_out: '2099-06-01', quantity: 1 }] },
    { ...request, items: [{ ...multiItems[2], price_unit: 'per_hour' }] },
    { ...request, items: [{ ...multiItems[2], price_unit: 'per_trip' }] },
    { ...request, items: [{ ...multiItems[2], extra: true }] },
  ]) assert.throws(() => validateCheckout(bad));
});

test('dynamic module requires a real validator binding and defaults the HTTP lock adapter', () => {
  assert.throws(() => CheckoutModule.register({ inventoryValidation: { provide: 'WRONG', useValue: {} } }));
  const module = CheckoutModule.register({ inventoryValidation: { provide: INVENTORY_VALIDATION, useValue: {} } });
  assert.ok(module.providers.some((provider) => provider.provide === INVENTORY_LOCK && provider.useExisting));
});

test('persists all normalized daily rows from mixed ticket, accommodation, and transport input', async () => {
  const h = harness(); const result = await h.service.reserve(userId, { ...request, items: multiItems });
  assert.equal(result.status, 'unpaid'); assert.equal(result.payment_ready, false); assert.equal(result.items.length, 5);
  assert.equal(h.lines.get(result.checkout_id).length, 5);
  assert.ok(result.items.every((line) => Object.hasOwn(line, 'item_type') && Object.hasOwn(line, 'visit_date')));
  assert.ok(result.items.filter((line) => line.item_type === 'transport').every((line) => line.rental_scheme === 'with_driver'));
});

test('aggregates overlapping checkout demand and rejects duplicate, missing, unexpected, and mismatched inventory days', async () => {
  const duplicateTickets = [ticket, { ...ticket, quantity: 3 }];
  const aggregateTicket = harness({ validation: async () => ({ status: 'validated_and_locked', items: normalized(duplicateTickets) }) });
  const ticketResult = await aggregateTicket.service.reserve(userId, { idempotency_key: 'ticket-aggregate-001', items: duplicateTickets });
  assert.equal(ticketResult.items.length, 1); assert.equal(ticketResult.items[0].quantity, 5);
  const overlapping = [
    { item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222', check_in: '2099-06-01', check_out: '2099-06-03', quantity: 1 },
    { item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222', check_in: '2099-06-02', check_out: '2099-06-04', quantity: 2 },
  ];
  const good = normalized(overlapping);
  const accepted = harness({ validation: async () => ({ status: 'validated_and_locked', items: good }) });
  assert.equal((await accepted.service.reserve(userId, { idempotency_key: 'overlap-001', items: overlapping })).items[1].quantity, 3);
  const badResults = [
    { status: 'validated_and_locked', items: good.slice(1) },
    { status: 'validated_and_locked', items: [...good, { ...good[0], visit_date: '2099-06-05' }] },
    { status: 'validated_and_locked', items: [{ ...good[0], quantity: 99 }, ...good.slice(1)] },
    { status: 'validated_and_locked', items: [{ ...good[0], item_reference_id: 'dddddddd-4444-4444-8444-444444444444' }, ...good.slice(1)] },
    { status: 'validated_and_locked', items: [{ ...good[0], rental_scheme: 'self_drive' }, ...good.slice(1)] },
    { status: 'validated_and_locked', items: [...good, good[0]] },
    { status: 'wrong', items: good },
  ];
  for (const result of badResults) {
    const h = harness({ validation: async () => result });
    await assert.rejects(h.service.reserve(userId, { idempotency_key: 'overlap-002', items: overlapping }));
    assert.equal(h.rows.size, 0); assert.equal(h.releases.length, 1);
  }
  const transportDays = normalized([multiItems[2]]);
  const schemeMismatch = harness({ validation: async () => ({ status: 'validated_and_locked', items: transportDays.map((line) => ({ ...line, rental_scheme: 'self_drive' })) }) });
  await assert.rejects(schemeMismatch.service.reserve(userId, { idempotency_key: 'scheme-001', items: [multiItems[2]] }));
  assert.equal(schemeMismatch.releases.length, 1);
});

test('validator error and booking item failure roll back the complete checkout and compensate', async () => {
  for (const h of [
    harness({ validation: async () => { throw Object.assign(new Error('unavailable'), { statusCode: 409 }); } }),
    harness({ failItemInsert: true }),
    harness({ failCommit: true }),
  ]) {
    await assert.rejects(h.service.reserve(userId, request));
    assert.equal(h.rows.size, 0); assert.equal(h.releases.length, 1);
  }
});

test('retries serialization failures up to three times under the same external inventory lock', async () => {
  for (const code of ['40001', '40P01']) {
    const h = harness({ retryCodes: [code] }); let validations = 0;
    h.service.inventory.validateAndReserve = async (_tx, items) => { validations += 1; return { status: 'validated_and_locked', items: normalized(items) }; };
    const result = await h.service.reserve(userId, { ...request, idempotency_key: `retry-${code}` });
    assert.equal(result.status, 'unpaid'); assert.equal(validations, 2);
    assert.equal(h.calls.acquire, 1); assert.equal(h.releases.length, 0);
  }
  const exhausted = harness({ retryCodes: ['40001', '40001', '40001'] });
  await assert.rejects(exhausted.service.reserve(userId, { ...request, idempotency_key: 'retry-exhausted' }), { status: 503 });
  assert.equal(exhausted.calls.acquire, 1); assert.equal(exhausted.releases.length, 1);
});

test('expired external lock is rejected before transaction start', async () => {
  const h = harness({ expiresAt: '2001-02-10T12:00:00.000Z' });
  await assert.rejects(h.service.reserve(userId, request), { status: 409 });
  assert.equal(h.calls.acquire, 1); assert.equal(h.releases.length, 1);
});

test('lock expiry during validation rolls back instead of committing checkout rows', async () => {
  const h = harness({ expiresAt: new Date(Date.now() + 25).toISOString(), validation: async (_tx, items) => {
    await new Promise((resolve) => setTimeout(resolve, 35));
    return { status: 'validated_and_locked', items: normalized(items) };
  } });
  await assert.rejects(h.service.reserve(userId, request), { status: 409 });
  assert.equal(h.rows.size, 0); assert.equal(h.releases.length, 1);
});

test('rollback failure destroys the PostgreSQL connection', async () => {
  const h = harness({ failItemInsert: true, rollbackFails: true });
  await assert.rejects(h.service.reserve(userId, request), { status: 503 });
  assert.ok(h.destroyed.includes(true)); assert.equal(h.releases.length, 1);
});

test('ambiguous commit reconciles a persisted checkout and retains its inventory hold', async () => {
  const h = harness({ ambiguousCommit: true });
  const result = await h.service.reserve(userId, request);
  assert.equal(result.checkout_id, '123e4567-e89b-42d3-a456-426614174009');
  assert.equal(h.releases.length, 0);
});

test('maps Nest style inventory errors structurally across package boundaries', async () => {
  for (const [status, expected] of [[400, 400], [404, 404], [409, 409], [503, 503]]) {
    const h = harness({ validation: async () => { throw { getStatus: () => status, getResponse: () => ({ statusCode: status, code: `INVENTORY_${status}` }) }; } });
    await assert.rejects(h.service.reserve(userId, { ...request, idempotency_key: `structured-${status}` }), { status: expected });
    assert.equal(h.releases.length, 1);
  }
});

test('database connection failure and lock failure do not open a database transaction', async () => {
  const dbFailure = harness(); dbFailure.pool.connect = async () => { throw new Error('connection failed'); };
  await assert.rejects(dbFailure.service.reserve(userId, request), { status: 503 }); assert.equal(dbFailure.calls.acquire, 0);
  const lockFailure = harness({ lockFails: true });
  await assert.rejects(lockFailure.service.reserve(userId, request), { status: 409 }); assert.equal(lockFailure.releases.length, 0);
});

test('same key returns the same persisted normalized checkout and rejects changed payload', async () => {
  const h = harness(); const first = await h.service.reserve(userId, { ...request, items: multiItems });
  const second = await h.service.reserve(userId, { ...request, items: [...multiItems].reverse() });
  assert.equal(first.checkout_id, second.checkout_id); assert.deepEqual(first.items, second.items); assert.equal(h.calls.acquire, 1);
  const { idempotent: _first, ...stableFirst } = first; const { idempotent: _second, ...stableSecond } = second;
  assert.deepEqual(stableFirst, stableSecond);
  await assert.rejects(h.service.reserve(userId, { ...request, items: [{ ...ticket, quantity: 4 }] }), { status: 409 });
  const duplicateKey = 'semantic-duplicate-001';
  const duplicateLines = [{ ...ticket, quantity: 2 }, { ...ticket, quantity: 3 }];
  const duplicate = harness();
  const split = await duplicate.service.reserve(userId, { idempotency_key: duplicateKey, items: duplicateLines });
  const merged = await duplicate.service.reserve(userId, { idempotency_key: duplicateKey, items: [{ ...ticket, quantity: 5 }] });
  assert.equal(split.checkout_id, merged.checkout_id); assert.equal(duplicate.calls.acquire, 1);
});

test('concurrent identical keys serialize before acquiring the external inventory lock', async () => {
  const h = harness(); let allowValidation; let entered;
  const gate = new Promise((resolve) => { allowValidation = resolve; }); const started = new Promise((resolve) => { entered = resolve; });
  h.service.inventory.validateAndReserve = async (_tx, items) => { entered(); await gate; return { status: 'validated_and_locked', items: normalized(items) }; };
  const firstPromise = h.service.reserve(userId, request); await started;
  const secondPromise = h.service.reserve(userId, request); allowValidation();
  const [first, second] = await Promise.all([firstPromise, secondPromise]);
  assert.equal(first.checkout_id, second.checkout_id); assert.equal(h.calls.acquire, 1);
});

test('release failures are logged and retried from encrypted compensation data', async () => {
  const h = harness({ failItemInsert: true, releaseFails: true }); await assert.rejects(h.service.reserve(userId, request));
  assert.ok(h.logs.some((line) => line.event === 'checkout_lock_compensation_failed'));
  const queued = h.compensation.get('reservation-test'); assert.ok(queued); assert.equal(queued.lock_tokens_encrypted.includes('secret-token'), false);
  assert.equal(JSON.stringify(h.logs).includes('secret-token'), false);
  h.locks.release = async () => {}; assert.equal(await h.service.retryPendingCompensations(), 1); assert.equal(h.compensation.size, 0);
});

test('confirm requires paid booking; unpaid, cancelled, and expired release paths are controlled', async () => {
  const h = harness(); const result = await h.service.reserve(userId, request);
  await assert.rejects(h.service.confirmInventoryReservation(result.checkout_id), { status: 409 });
  assert.equal(h.calls.confirm, 0);
  h.rows.get(result.checkout_id).status = 'paid';
  await assert.rejects(h.service.releaseInventoryReservation(result.checkout_id), { status: 409 });
  assert.equal((await h.service.confirmInventoryReservation(result.checkout_id)).reservation_status, 'confirmed');
  assert.equal(h.calls.confirm, 1);

  const expired = harness(); const old = await expired.service.reserve(userId, request);
  expired.rows.get(old.checkout_id).expires_at = '2001-02-10T12:00:00.000Z';
  const expiredResponse = await expired.service.releaseInventoryReservation(old.checkout_id);
  assert.equal(expiredResponse.reservation_status, 'expired');
  assert.equal(expiredResponse.status, 'cancelled');
  const cancelled = harness(); const cancelledCheckout = await cancelled.service.reserve(userId, request);
  cancelled.rows.get(cancelledCheckout.checkout_id).status = 'cancelled';
  assert.equal((await cancelled.service.releaseInventoryReservation(cancelledCheckout.checkout_id)).reservation_status, 'released');
});

test('release lifecycle works for unpaid checkout without returning lock tokens', async () => {
  const h = harness(); const result = await h.service.reserve(userId, request);
  const released = await h.service.releaseInventoryReservation(result.checkout_id);
  assert.equal(released.reservation_status, 'released'); assert.equal(JSON.stringify(released).includes('secret-token'), false);
});
