const test = require('node:test');
const assert = require('node:assert/strict');
const { InventoryLockAdapter } = require('../dist/checkout/inventory-lock.adapter');

test('maps accommodation nights and per-day transport to Squad 5 item/date payload', async () => {
  let sent;
  const adapter = new InventoryLockAdapter('http://lock.test', async (_url, options) => {
    sent = JSON.parse(options.body);
    return new Response(JSON.stringify({ success: true, data: { reservationId: 'r1', expiresAt: '2099-01-01T00:00:00Z', locks: [{ key: 'k', lockToken: 't' }] } }), { status: 201 });
  });
  const result = await adapter.acquire('123e4567-e89b-42d3-a456-426614174001', [
    { type: 'accommodation', itemId: '123e4567-e89b-42d3-a456-426614174002', quantity: 2, checkInDate: '2099-02-10', checkOutDate: '2099-02-12' },
    { type: 'transport', itemId: '123e4567-e89b-42d3-a456-426614174003', quantity: 1, startDate: '2099-02-10', duration: 2, priceUnit: 'per_day' },
  ]);
  assert.deepEqual(sent.items.map((item) => item.date), ['2099-02-10', '2099-02-11', '2099-02-10', '2099-02-11']);
  assert.equal(result.reservationId, 'r1'); assert.deepEqual(result.lockTokens, [{ key: 'k', lockToken: 't' }]);
});

test('rejects per-hour transport because Squad 5 keys only by date', async () => {
  let called = false;
  const adapter = new InventoryLockAdapter('http://lock.test', async () => { called = true; throw new Error('unexpected'); });
  await assert.rejects(adapter.acquire('user', [{ type: 'transport', itemId: '123e4567-e89b-42d3-a456-426614174003', quantity: 1, startDate: '2099-02-10', duration: 2, priceUnit: 'per_hour' }]));
  assert.equal(called, false);
});

test('uses the exact Squad 5 confirm and release payload and endpoints', async () => {
  const calls = [];
  const adapter = new InventoryLockAdapter('http://lock.test/', async (url, options) => {
    calls.push([url, JSON.parse(options.body)]);
    return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
  });
  const tokens = [{ key: 'private-key', lockToken: 'private-token' }];
  await adapter.confirm('reservation', tokens); await adapter.release('reservation', tokens);
  assert.equal(calls[0][0], 'http://lock.test/api/v1/inventory/confirm');
  assert.deepEqual(calls[0][1], { reservationId: 'reservation', lockTokens: tokens });
  assert.equal(calls[1][0], 'http://lock.test/api/v1/inventory/release');
});

test('maps Squad 5 conflicts without exposing dependency response text', async () => {
  const adapter = new InventoryLockAdapter('http://lock.test', async () => new Response(JSON.stringify({ success: false, code: 'OUT_OF_STOCK', message: 'internal detail' }), { status: 409 }));
  await assert.rejects(adapter.acquire('user', [{ type: 'ticket', itemId: '123e4567-e89b-42d3-a456-426614174000', quantity: 1, visitDate: '2099-02-10' }]), (error) => error.getStatus() === 409 && !error.message.includes('internal detail'));
});
