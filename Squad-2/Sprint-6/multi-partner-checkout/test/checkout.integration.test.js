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
  const item = { type: 'ticket', itemId: '123e4567-e89b-42d3-a456-426614174000', quantity: 2, visitDate: '2099-02-10' };
  const locks = {
    acquire: async () => ({ reservationId: `test-${randomUUID()}`, lockTokens: [{ key: 'test', lockToken: 'test-token' }], expiresAt: '2099-02-10T12:00:00.000Z' }),
    release: async () => {},
    confirm: async () => {},
  };
  const inventory = { validateAndReserve: async (_tx, items) => ({ success: true, items }) };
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
