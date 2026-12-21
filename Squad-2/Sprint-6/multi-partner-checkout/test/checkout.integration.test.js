const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { CheckoutService } = require('../dist/checkout/checkout.service');
const { LockTokenCrypto } = require('../dist/checkout/lock-token-crypto');

const enabled = Boolean(process.env.DATABASE_URL && process.env.CHECKOUT_TEST_USER_ID && process.env.CHECKOUT_LOCK_TOKEN_KEY);
test('persists a checkout and its lines atomically in PostgreSQL', { skip: !enabled }, async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const key = `checkout-integration-${randomUUID()}`;
  let checkoutId;
  const item = { item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111', quantity: 2, visit_date: '2099-06-01' };
  const locks = {
    acquire: async () => ({ reservation_id: `test-${randomUUID()}`, lock_tokens: [{ key: 'test', lock_token: 'test-token' }], expires_at: '2099-02-10T12:00:00.000Z' }),
    release: async () => {},
    confirm: async () => {},
  };
  const inventory = { validateAndReserve: async (_tx, items) => ({
    status: 'validated_and_locked',
    items: items.map((line) => ({ item_type: 'ticket', item_reference_id: line.ticket_id, visit_date: line.visit_date, quantity: line.quantity })),
  }) };
  try {
    const result = await new CheckoutService(db, inventory, locks, new LockTokenCrypto()).reserve(process.env.CHECKOUT_TEST_USER_ID, { idempotency_key: key, items: [item] });
    checkoutId = result.checkout_id;
    const stored = await db.query('SELECT COUNT(*)::int AS count FROM booking_items WHERE booking_id = $1', [checkoutId]);
    assert.equal(stored.rows[0].count, 1);
    assert.equal(result.status, 'unpaid');
  } finally {
    if (checkoutId) await db.query('DELETE FROM bookings WHERE id = $1', [checkoutId]);
    await db.end();
  }
});
