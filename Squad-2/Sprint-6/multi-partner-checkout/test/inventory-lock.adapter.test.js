const test = require('node:test');
const assert = require('node:assert/strict');
const { InventoryLockAdapter } = require('../dist/checkout/inventory-lock.adapter');

test('translates snake_case ticket, accommodation nights, and transport days to Squad 5 camelCase API', async () => {
  let sent;
  const adapter = new InventoryLockAdapter('http://lock.test', async (_url, options) => {
    sent = JSON.parse(options.body);
    return new Response(JSON.stringify({ success: true, data: { reservationId: 'r1', expiresAt: '2099-01-01T00:00:00Z', locks: [{ key: 'k', lockToken: 't' }] } }), { status: 201 });
  });
  const result = await adapter.acquire('123e4567-e89b-42d3-a456-426614174001', [
    { item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111', visit_date: '2099-06-01', quantity: 3 },
    { item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222', check_in: '2099-06-01', check_out: '2099-06-03', quantity: 2 },
    { item_type: 'transport', transport_id: 'cccccccc-3333-4333-8333-333333333333', rental_scheme: 'with_driver', price_unit: 'per_day', start_date: '2099-06-01', end_date: '2099-06-03', quantity: 1 },
  ]);
  assert.deepEqual(sent, { userId: '123e4567-e89b-42d3-a456-426614174001', items: [
    { itemType: 'ticket', itemId: 'aaaaaaaa-1111-4111-8111-111111111111', date: '2099-06-01', quantity: 3 },
    { itemType: 'accommodation', itemId: 'bbbbbbbb-2222-4222-8222-222222222222', date: '2099-06-01', quantity: 2 },
    { itemType: 'accommodation', itemId: 'bbbbbbbb-2222-4222-8222-222222222222', date: '2099-06-02', quantity: 2 },
    { itemType: 'transport', itemId: 'cccccccc-3333-4333-8333-333333333333', date: '2099-06-01', quantity: 1 },
    { itemType: 'transport', itemId: 'cccccccc-3333-4333-8333-333333333333', date: '2099-06-02', quantity: 1 },
  ] });
  assert.equal(result.reservation_id, 'r1'); assert.deepEqual(result.lock_tokens, [{ key: 'k', lock_token: 't' }]);
});

test('uses exact Squad 5 confirm/release request fields and routes', async () => {
  const calls = [];
  const adapter = new InventoryLockAdapter('http://lock.test/', async (url, options) => {
    calls.push([url, JSON.parse(options.body)]); return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
  });
  const tokens = [{ key: 'private-key', lock_token: 'private-token' }];
  await adapter.confirm('reservation', tokens); await adapter.release('reservation', tokens);
  assert.equal(calls[0][0], 'http://lock.test/api/v1/inventory/confirm');
  assert.deepEqual(calls[0][1], { reservationId: 'reservation', lockTokens: [{ key: 'private-key', lockToken: 'private-token' }] });
  assert.equal(calls[1][0], 'http://lock.test/api/v1/inventory/release');
});

test('maps lock conflicts without exposing Squad 5 response text', async () => {
  const adapter = new InventoryLockAdapter('http://lock.test', async () => new Response(JSON.stringify({ success: false, code: 'OUT_OF_STOCK', message: 'internal detail' }), { status: 409 }));
  await assert.rejects(adapter.acquire('user', [{ item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111', visit_date: '2099-06-01', quantity: 1 }]), (error) => error.getStatus() === 409 && !error.message.includes('internal detail'));
});
