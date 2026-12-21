import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { INVENTORY_LOCK, INVENTORY_VALIDATION, PG_POOL, type CheckoutItem, type InventoryLockPort, type InventoryLockResult, type InventoryValidationPort } from '../contracts/checkout.types';
import { validateCheckout } from './checkout.dto';
import { LockTokenCrypto } from './lock-token-crypto';

type CheckoutRow = {
  checkout_id: string; booking_code: string; status: string; expires_at: Date | string;
  idempotency_key: string; request_fingerprint: string; reservation_id: string;
  inventory_reservation_status: string; lock_tokens_encrypted: string | null;
};

@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    @Inject(INVENTORY_VALIDATION) private readonly inventory: InventoryValidationPort,
    @Inject(INVENTORY_LOCK) private readonly locks: InventoryLockPort,
    private readonly tokenCrypto: LockTokenCrypto,
  ) {}

  async reserve(userId: string, body: unknown) {
    if (!isUuid(userId)) throw new BadRequestException('Identitas pengguna terautentikasi tidak valid');
    userId = userId.toLowerCase();
    const request = validateCheckout(body);
    const fingerprint = createHash('sha256').update(JSON.stringify(request.items.map(canonicalItem).sort())).digest('hex');
    const idempotencyIdentity = `${userId}:${request.idempotency_key}`;
    let client: PoolClient | undefined;
    let advisoryHeld = false;
    let lock: InventoryLockResult | undefined;
    let transactionStarted = false;
    let commitAttempted = false;
    let insertedCheckoutId: string | undefined;
    let destroyClient = false;

    try {
      client = await this.db.connect();
      await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [idempotencyIdentity]);
      advisoryHeld = true;
      const prior = await findByKey(client, userId, request.idempotency_key);
      if (prior) {
        this.assertSameRequest(prior, fingerprint);
        return await this.response(client, prior, true);
      }

      // The session advisory lock serializes matching keys without holding a DB transaction over this HTTP call.
      lock = await this.locks.acquire(userId, request.items);
      if (!Number.isFinite(Date.parse(lock.expiresAt)) || Date.parse(lock.expiresAt) <= Date.now()) {
        throw new ConflictException('Inventory lock kedaluwarsa sebelum checkout tersimpan');
      }
      const encryptedTokens = this.tokenCrypto.encrypt(lock.lockTokens);

      await client.query('BEGIN');
      transactionStarted = true;
      const validated = await this.inventory.validateAndReserve(client, request.items);
      if (!validInventoryResult(request.items, validated?.items, validated?.success)) {
        throw new ServiceUnavailableException('Inventory validation mengembalikan hasil yang tidak konsisten');
      }
      const inserted = await client.query<{ checkout_id: string }>(
        `INSERT INTO bookings (
           booking_code, user_id, total_amount, status, expires_at, idempotency_key,
           request_fingerprint, inventory_reservation_id, inventory_reservation_status,
           inventory_expires_at, inventory_lock_tokens_encrypted
         ) VALUES ($1, $2, 0, 'unpaid', $3, $4, $5, $6, 'locked', $3, $7)
         RETURNING id::text AS checkout_id`,
        [`NG-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`, userId, lock.expiresAt,
          request.idempotency_key, fingerprint, lock.reservationId, encryptedTokens],
      );
      insertedCheckoutId = inserted.rows[0]?.checkout_id;
      if (!insertedCheckoutId) throw new ServiceUnavailableException('Database tidak mengembalikan checkout yang dibuat');
      for (const item of validated.items) {
        await client.query(
          `INSERT INTO booking_items (booking_id, item_type, item_reference_id, visit_date, quantity, price_per_unit, subtotal, checkout_details)
           VALUES ($1, $2, $3, $4::date, $5, 0, 0, $6::jsonb)`,
          [insertedCheckoutId, item.type, item.itemId, primaryDate(item), item.quantity, JSON.stringify(item)],
        );
      }
      commitAttempted = true;
      await client.query('COMMIT');
      transactionStarted = false;
      const created = await findById(client, insertedCheckoutId);
      if (!created) throw new ServiceUnavailableException('Checkout tersimpan tetapi tidak dapat dibaca');
      return await this.response(client, created, false);
    } catch (error) {
      if (client && transactionStarted) {
        await client.query('ROLLBACK').then(() => { transactionStarted = false; }).catch((rollbackError) => {
          this.log('checkout_rollback_failed', rollbackError, { checkoutId: insertedCheckoutId });
          destroyClient = true;
        });
      }
      // COMMIT errors can have an ambiguous outcome; inspect the idempotency row before releasing its Redis hold.
      if (client && commitAttempted) {
        try {
          const committed = await findByKey(client, userId, request.idempotency_key);
          if (committed) {
            this.assertSameRequest(committed, fingerprint);
            return await this.response(client, committed, false);
          }
        } catch (lookupError) {
          this.log('checkout_commit_outcome_unknown', lookupError, { checkoutId: insertedCheckoutId });
          throw new ServiceUnavailableException('Checkout outcome is being reconciled; retry with the same idempotency key');
        }
      }
      if (lock) await this.compensate(lock, request.idempotency_key, error);
      if (error instanceof HttpException) throw error;
      if (error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 409) {
        throw new ConflictException('Inventory tidak tersedia');
      }
      if (error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 400) {
        throw new BadRequestException('Inventory menolak request checkout');
      }
      this.log('checkout_database_failed', error, { checkoutId: insertedCheckoutId });
      throw new ServiceUnavailableException('Checkout sementara tidak tersedia');
    } finally {
      if (client && advisoryHeld) {
        try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [idempotencyIdentity]); }
        catch (error) { this.log('checkout_advisory_unlock_failed', error, { userId }); client.release(true); client = undefined; }
      }
      client?.release(destroyClient);
    }
  }

  async confirmInventoryReservation(checkoutId: string) {
    return this.runLifecycle(checkoutId, 'confirm');
  }

  async releaseInventoryReservation(checkoutId: string) {
    return this.runLifecycle(checkoutId, 'release');
  }

  async retryPendingCompensations(limit = 25) {
    const due = await this.db.query<{ id: string; reservation_id: string; lock_tokens_encrypted: string }>(
      `WITH due AS (
         SELECT id FROM checkout_lock_compensations
         WHERE next_attempt_at <= now() AND (claimed_until IS NULL OR claimed_until <= now())
         ORDER BY id FOR UPDATE SKIP LOCKED LIMIT $1
       )
       UPDATE checkout_lock_compensations c SET claimed_until = now() + interval '30 seconds'
       FROM due WHERE c.id = due.id
       RETURNING c.id, c.reservation_id, c.lock_tokens_encrypted`, [Math.max(1, Math.min(limit, 100))],
    );
    for (const row of due.rows) {
      try {
        const tokens = this.tokenCrypto.decrypt<InventoryLockResult['lockTokens']>(row.lock_tokens_encrypted);
        await this.locks.release(row.reservation_id, tokens);
        await this.db.query('DELETE FROM checkout_lock_compensations WHERE id = $1', [row.id]);
      } catch (error) {
        this.log('checkout_compensation_retry_failed', error, { compensationId: row.id, reservationId: row.reservation_id });
        await this.db.query(
          `UPDATE checkout_lock_compensations SET attempts = attempts + 1,
             next_attempt_at = now() + LEAST(interval '1 hour', interval '5 seconds' * power(2, LEAST(attempts, 10))),
             claimed_until = NULL, last_error_code = $2 WHERE id = $1`, [row.id, errorCode(error)],
        );
      }
    }
    return due.rowCount ?? 0;
  }

  private async runLifecycle(checkoutId: string, operation: 'confirm' | 'release') {
    if (!isUuid(checkoutId)) throw new BadRequestException('checkout_id tidak valid');
    let client: PoolClient | undefined;
    const identity = `checkout-lifecycle:${checkoutId}`;
    let held = false;
    let destroyClient = false;
    try {
      client = await this.db.connect();
      await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [identity]);
      held = true;
      const row = await findById(client, checkoutId);
      if (!row) throw new ConflictException('Checkout tidak ditemukan');
      const terminal = operation === 'confirm' ? 'confirmed' : 'released';
      if (row.inventory_reservation_status === terminal) return await this.response(client, row, true);
      if (row.inventory_reservation_status !== 'locked' || !row.lock_tokens_encrypted) throw new ConflictException('Reservation tidak lagi aktif');
      if (Date.parse(String(row.expires_at)) <= Date.now()) {
        await client.query(`UPDATE bookings SET inventory_reservation_status = 'expired', inventory_lock_tokens_encrypted = NULL WHERE id = $1`, [checkoutId]);
        throw new ConflictException('Inventory reservation telah kedaluwarsa');
      }
      const tokens = this.tokenCrypto.decrypt<InventoryLockResult['lockTokens']>(row.lock_tokens_encrypted);
      await this.locks[operation](row.reservation_id, tokens);
      await client.query(`UPDATE bookings SET inventory_reservation_status = $2, inventory_lock_tokens_encrypted = NULL WHERE id = $1`, [checkoutId, terminal]);
      const updated = await findById(client, checkoutId);
      if (!updated) throw new ServiceUnavailableException('Checkout lifecycle tidak dapat dibaca');
      return await this.response(client, updated, false);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.log(`checkout_inventory_${operation}_failed`, error, { checkoutId });
      throw new ServiceUnavailableException('Inventory reservation lifecycle sementara tidak tersedia');
    } finally {
      if (client && held) {
        try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [identity]); }
        catch (error) { this.log('checkout_lifecycle_unlock_failed', error, { checkoutId }); destroyClient = true; }
      }
      client?.release(destroyClient);
    }
  }

  private async response(client: PoolClient, row: CheckoutRow, idempotent: boolean) {
    const lines = await client.query<{ checkout_details: CheckoutItem }>(
      'SELECT checkout_details FROM booking_items WHERE booking_id = $1 ORDER BY id', [row.checkout_id],
    );
    return {
      checkout_id: row.checkout_id,
      booking_code: row.booking_code,
      status: row.status,
      expires_at: row.expires_at,
      reservation_id: row.reservation_id,
      reservation_status: row.inventory_reservation_status,
      items: lines.rows.map((line) => line.checkout_details),
      idempotent,
      payment_ready: false,
    };
  }

  private assertSameRequest(row: CheckoutRow, fingerprint: string) {
    if (row.request_fingerprint !== fingerprint) throw new ConflictException('idempotency_key sudah digunakan untuk payload yang berbeda');
  }

  private async compensate(lock: InventoryLockResult, idempotencyKey: string, cause: unknown) {
    try {
      await this.locks.release(lock.reservationId, lock.lockTokens);
    } catch (releaseError) {
      this.log('checkout_lock_compensation_failed', releaseError, { reservationId: lock.reservationId, idempotencyKey, causeCode: errorCode(cause) });
      try {
        await this.db.query(
          `INSERT INTO checkout_lock_compensations (reservation_id, idempotency_key, lock_tokens_encrypted, last_error_code)
           VALUES ($1, $2, $3, $4) ON CONFLICT (reservation_id) DO NOTHING`,
          [lock.reservationId, idempotencyKey, this.tokenCrypto.encrypt(lock.lockTokens), errorCode(releaseError)],
        );
      } catch (queueError) {
        this.log('checkout_compensation_persist_failed', queueError, { reservationId: lock.reservationId, idempotencyKey });
      }
    }
  }

  private log(event: string, error: unknown, fields: Record<string, string | undefined>) {
    this.logger.error(JSON.stringify({ event, ...fields, errorCode: errorCode(error) }));
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function primaryDate(item: CheckoutItem) {
  return item.type === 'ticket' ? item.visitDate : item.type === 'accommodation' ? item.checkInDate : item.startDate;
}

function validInventoryResult(request: CheckoutItem[], result: CheckoutItem[] | undefined, success: unknown): result is CheckoutItem[] {
  if (success !== true || !Array.isArray(result) || request.length !== result.length) return false;
  const expected = request.map(canonicalItem).sort();
  const actual = result.map(canonicalItem).sort();
  return expected.every((item, index) => item === actual[index]);
}

function canonicalItem(item: CheckoutItem) {
  return item.type === 'ticket'
    ? JSON.stringify(['ticket', item.itemId, item.quantity, item.visitDate])
    : item.type === 'accommodation'
      ? JSON.stringify(['accommodation', item.itemId, item.quantity, item.checkInDate, item.checkOutDate])
      : JSON.stringify(['transport', item.itemId, item.quantity, item.startDate, item.duration, item.priceUnit]);
}

function errorCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code.slice(0, 64);
  return error instanceof Error ? error.name : 'UNKNOWN';
}

async function findByKey(client: PoolClient, userId: string, key: string) {
  const result = await client.query<CheckoutRow>(
    `SELECT id::text AS checkout_id, booking_code, status, expires_at, idempotency_key,
       request_fingerprint, inventory_reservation_id AS reservation_id, inventory_reservation_status,
       inventory_lock_tokens_encrypted AS lock_tokens_encrypted
     FROM bookings WHERE user_id = $1 AND idempotency_key = $2`, [userId, key],
  );
  return result.rows[0];
}

async function findById(client: PoolClient, checkoutId: string) {
  const result = await client.query<CheckoutRow>(
    `SELECT id::text AS checkout_id, booking_code, status, expires_at, idempotency_key,
       request_fingerprint, inventory_reservation_id AS reservation_id, inventory_reservation_status,
       inventory_lock_tokens_encrypted AS lock_tokens_encrypted
     FROM bookings WHERE id = $1`, [checkoutId],
  );
  return result.rows[0];
}
