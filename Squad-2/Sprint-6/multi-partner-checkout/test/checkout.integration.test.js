const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
process.env.NODE_PATH = path.resolve(__dirname, '../../../Sprint-4/production-api/node_modules');
require('node:module').Module._initPaths();
const { Pool } = require('pg');
const { CheckoutService } = require('../dist/checkout/checkout.service');
const { LockTokenCrypto } = require('../dist/checkout/lock-token-crypto');
const { InventoryValidationService } = require('../../production-api/dist/inventory/inventory-validation.service');
const { TicketInventoryRepository } = require('../../production-api/dist/inventory/ticket-inventory.repository');
const { AccommodationInventoryRepository } = require('../../production-api/dist/inventory/accommodation-inventory.repository');
const { TransportInventoryRepository } = require('../../production-api/dist/inventory/transport-inventory.repository');

test('combined checkout uses the real inventory validator and rolls back unavailable inventory', { skip: !process.env.DATABASE_URL }, async () => {
  for (const name of ['CHECKOUT_TEST_USER_ID', 'CHECKOUT_TEST_TICKET_ID', 'CHECKOUT_LOCK_TOKEN_KEY']) {
    assert.ok(process.env[name], `${name} is required when DATABASE_URL is set`);
  }
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const visitDate = process.env.CHECKOUT_TEST_VISIT_DATE || '2099-06-01';
  const nextVisitDate = new Date(Date.parse(`${visitDate}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const items = [visitDate, nextVisitDate].map((date) => ({ item_type: 'ticket', ticket_id: process.env.CHECKOUT_TEST_TICKET_ID, quantity: 1, visit_date: date }));
  const inventory = new InventoryValidationService(new TicketInventoryRepository(), new AccommodationInventoryRepository(), new TransportInventoryRepository());
  const locks = {
    acquire: async () => ({ reservation_id: `test-${randomUUID()}`, lock_tokens: [{ key: 'test', lock_token: 'test-token' }], expires_at: '2099-02-10T12:00:00.000Z' }),
    release: async () => {},
    confirm: async () => {},
  };
  const key = `checkout-integration-${randomUUID()}`;
  const checkoutIds = new Set();
  const unavailableId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  try {
    const service = new CheckoutService(db, inventory, locks, new LockTokenCrypto());
    const result = await service.reserve(process.env.CHECKOUT_TEST_USER_ID, { idempotency_key: key, items });
    checkoutIds.add(result.checkout_id);
    const stored = await db.query('SELECT COUNT(*)::int AS count FROM booking_items WHERE booking_id = $1', [result.checkout_id]);
    assert.equal(stored.rows[0].count, 2);
    assert.equal(result.status, 'unpaid');
    const replay = await service.reserve(process.env.CHECKOUT_TEST_USER_ID, { idempotency_key: key, items: [...items].reverse() });
    assert.equal(replay.checkout_id, result.checkout_id);
    assert.equal(replay.idempotent, true);

    const simultaneous = await Promise.all(['checkout-concurrent-a-', 'checkout-concurrent-b-'].map((prefix) =>
      service.reserve(process.env.CHECKOUT_TEST_USER_ID, { idempotency_key: `${prefix}${randomUUID()}`, items }),
    ));
    for (const checkout of simultaneous) checkoutIds.add(checkout.checkout_id);

    const failedKey = `checkout-unavailable-${randomUUID()}`;
    await assert.rejects(service.reserve(process.env.CHECKOUT_TEST_USER_ID, { idempotency_key: failedKey, items: items.map((item) => ({ ...item, ticket_id: unavailableId })) }));
    const absent = await db.query('SELECT COUNT(*)::int AS count FROM bookings WHERE user_id = $1 AND idempotency_key = $2', [process.env.CHECKOUT_TEST_USER_ID, failedKey]);
    assert.equal(absent.rows[0].count, 0);
  } finally {
    for (const checkoutId of checkoutIds) await db.query('DELETE FROM bookings WHERE id = $1', [checkoutId]);
    await db.end();
  }
});
