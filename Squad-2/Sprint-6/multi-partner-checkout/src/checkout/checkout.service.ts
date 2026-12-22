import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { INVENTORY_LOCK, INVENTORY_VALIDATION, PG_POOL, type CheckoutItem, type InventoryDay, type InventoryLockPort, type InventoryLockResult, type InventoryValidationPort, type InventoryValidationResult } from '../contracts/checkout.types';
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
    const expectedDays = expectedInventoryDays(request.items);
    if (!expectedDays) throw new BadRequestException('Kebutuhan inventory harian tidak valid');
    const fingerprint = createHash('sha256').update(JSON.stringify([...expectedDays.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, item]) => item))).digest('hex');
    const idempotencyIdentity = `${userId}:${request.idempotency_key}`;
    let client: PoolClient | undefined;
    let advisoryHeld = false;
    let lock: InventoryLockResult | undefined;
    let insertedCheckoutId: string | undefined;
    let databaseCommitted = false;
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
      if (!Number.isFinite(Date.parse(lock.expires_at)) || Date.parse(lock.expires_at) <= Date.now()) {
        throw new ConflictException('Inventory lock kedaluwarsa sebelum checkout tersimpan');
      }
      const encryptedTokens = this.tokenCrypto.encrypt(lock.lock_tokens);

      insertedCheckoutId = await this.persistWithRetry(client, userId, request.items, request.idempotency_key, fingerprint, lock, encryptedTokens);
      databaseCommitted = true;
      const created = await findById(client, insertedCheckoutId);
      if (!created) throw new ServiceUnavailableException('Checkout tersimpan tetapi tidak dapat dibaca');
      return await this.response(client, created, false);
    } catch (error) {
      if (hasFlag(error, 'destroyClient')) destroyClient = true;
      // COMMIT errors can have an ambiguous outcome; inspect the idempotency row before releasing its Redis hold.
      if (isCommitOutcomeUnknown(error)) {
        try {
          // The original connection may have lost protocol state with COMMIT. Reconcile
          // through a fresh pool connection so an unread ReadyForQuery cannot mislead us.
          const reconcileClient = await this.db.connect();
          let committed: CheckoutRow | undefined;
          try {
            committed = await findByKey(reconcileClient, userId, request.idempotency_key);
            if (committed) {
              this.assertSameRequest(committed, fingerprint);
              return await this.response(reconcileClient, committed, false);
            }
          } finally {
            reconcileClient.release();
          }
        } catch (lookupError) {
          this.log('checkout_commit_outcome_unknown', lookupError, { checkout_id: insertedCheckoutId });
          throw new ServiceUnavailableException('Checkout outcome is being reconciled; retry with the same idempotency key');
        }
      }
      if (databaseCommitted) {
        this.log('checkout_committed_response_failed', error, { checkout_id: insertedCheckoutId });
        throw new ServiceUnavailableException('Checkout tersimpan; ulangi dengan idempotency key yang sama');
      }
      if (lock) await this.compensate(lock, request.idempotency_key, error);
      const mappedError = mapInventoryError(error);
      if (mappedError) throw mappedError;
      this.log('checkout_database_failed', error, { checkout_id: insertedCheckoutId });
      throw new ServiceUnavailableException('Checkout sementara tidak tersedia');
    } finally {
      if (client && advisoryHeld) {
        try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [idempotencyIdentity]); }
        catch (error) { this.log('checkout_advisory_unlock_failed', error, { user_id: userId }); client.release(true); client = undefined; }
      }
      client?.release(destroyClient);
    }
  }

  private async persistWithRetry(
    client: PoolClient, userId: string, items: readonly CheckoutItem[], idempotencyKey: string,
    fingerprint: string, lock: InventoryLockResult, encryptedTokens: string,
  ) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (Date.parse(lock.expires_at) <= Date.now()) throw new ConflictException('Inventory lock kedaluwarsa sebelum checkout tersimpan');
      let transactionStarted = false;
      let commitAttempted = false;
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        transactionStarted = true;
        const validated = await this.inventory.validateAndReserve(client, items);
        if (!validInventoryResult(items, validated)) throw new ServiceUnavailableException('Inventory validation mengembalikan hasil yang tidak konsisten');
        const inserted = await client.query<{ checkout_id: string }>(
          `INSERT INTO bookings (
             booking_code, user_id, total_amount, status, expires_at, idempotency_key,
             request_fingerprint, inventory_reservation_id, inventory_reservation_status,
             inventory_expires_at, inventory_lock_tokens_encrypted
           ) VALUES ($1, $2, 0, 'unpaid', $3, $4, $5, $6, 'locked', $3, $7)
           RETURNING id::text AS checkout_id`,
          [`NG-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`, userId, lock.expires_at,
            idempotencyKey, fingerprint, lock.reservation_id, encryptedTokens],
        );
        const checkoutId = inserted.rows[0]?.checkout_id;
        if (!checkoutId) throw new ServiceUnavailableException('Database tidak mengembalikan checkout yang dibuat');
        for (const item of validated.items) {
          await client.query(
            `INSERT INTO booking_items (booking_id, item_type, item_reference_id, visit_date, quantity, price_per_unit, subtotal, checkout_details)
             VALUES ($1, $2, $3, $4::date, $5, 0, 0, $6::jsonb)`,
            [checkoutId, item.item_type, item.item_reference_id, item.visit_date, item.quantity, JSON.stringify(item)],
          );
        }
        // Compare with PostgreSQL's clock after all writes and immediately before COMMIT.
        const { rows: clockRows } = await client.query<{ now: Date }>('SELECT statement_timestamp() AS now');
        if (!clockRows[0]?.now || Date.parse(lock.expires_at) <= new Date(clockRows[0].now).getTime()) {
          throw new ConflictException('Inventory lock kedaluwarsa sebelum checkout tersimpan');
        }
        commitAttempted = true;
        await client.query('COMMIT');
        return checkoutId;
      } catch (error) {
        let rollbackSucceeded = !transactionStarted;
        if (transactionStarted) {
          try { await client.query('ROLLBACK'); rollbackSucceeded = true; }
          catch (rollbackError) {
            this.log('checkout_rollback_failed', rollbackError, { checkout_id: undefined });
            const failure = new ServiceUnavailableException('Checkout transaction tidak dapat dipulihkan');
            markFlag(failure, 'destroyClient');
            if (commitAttempted) throw markFlag(markCommitOutcomeUnknown(failure), 'destroyClient');
            throw failure;
          }
        }
        if (commitAttempted && !isRetryableTransactionError(error)) throw markCommitOutcomeUnknown(error);
        if (!rollbackSucceeded || !isRetryableTransactionError(error) || attempt === 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, 20 * (2 ** (attempt - 1)) + Math.floor(Math.random() * 20)));
      }
    }
    throw new ServiceUnavailableException('Checkout sementara tidak tersedia');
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
        const tokens = this.tokenCrypto.decrypt<InventoryLockResult['lock_tokens']>(row.lock_tokens_encrypted);
        await this.locks.release(row.reservation_id, tokens);
        await this.db.query('DELETE FROM checkout_lock_compensations WHERE id = $1', [row.id]);
      } catch (error) {
        this.log('checkout_compensation_retry_failed', error, { compensation_id: String(row.id), reservation_id: row.reservation_id });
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
    let commitAttempted = false;
    try {
      client = await this.db.connect();
      await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [identity]);
      held = true;
      await client.query('BEGIN');
      const row = await findById(client, checkoutId, true);
      if (!row) throw new ConflictException('Checkout tidak ditemukan');
      const terminal = operation === 'confirm' ? 'confirmed' : 'released';
      if (operation === 'release' && row.inventory_reservation_status === 'expired') {
        commitAttempted = true;
        await client.query('COMMIT');
        return await this.response(client, row, true);
      }
      if (row.inventory_reservation_status === terminal) {
        commitAttempted = true;
        await client.query('COMMIT');
        return await this.response(client, row, true);
      }
      if (operation === 'confirm' && row.status !== 'paid') {
        throw new ConflictException('Inventory hanya dapat dikonfirmasi setelah booking berstatus paid');
      }
      const isExpired = row.status === 'unpaid' && Date.parse(String(row.expires_at)) <= Date.now();
      if (operation === 'release' && !isExpired && !['unpaid', 'cancelled'].includes(row.status)) {
        throw new ConflictException('Inventory hanya dapat dilepas untuk booking unpaid atau cancelled');
      }
      if (row.inventory_reservation_status !== 'locked' || !row.lock_tokens_encrypted) throw new ConflictException('Reservation tidak lagi aktif');
      if (isExpired) {
        await client.query(`UPDATE bookings SET status = 'cancelled', inventory_reservation_status = 'expired', inventory_lock_tokens_encrypted = NULL WHERE id = $1`, [checkoutId]);
        if (operation === 'release') {
          row.status = 'cancelled';
          row.inventory_reservation_status = 'expired';
          row.lock_tokens_encrypted = null;
          commitAttempted = true;
          await client.query('COMMIT');
          return await this.response(client, row, false);
        }
        throw new ConflictException('Inventory reservation telah kedaluwarsa');
      }
      const tokens = this.tokenCrypto.decrypt<InventoryLockResult['lock_tokens']>(row.lock_tokens_encrypted);
      await this.locks[operation](row.reservation_id, tokens);
      await client.query(
        `UPDATE bookings
         SET inventory_reservation_status = $2,
             status = CASE WHEN $3 = 'release' THEN 'cancelled' ELSE status END,
             inventory_lock_tokens_encrypted = NULL
         WHERE id = $1`, [checkoutId, terminal, operation],
      );
      commitAttempted = true;
      await client.query('COMMIT');
      const updated = await findById(client, checkoutId);
      if (!updated) throw new ServiceUnavailableException('Checkout lifecycle tidak dapat dibaca');
      return await this.response(client, updated, false);
    } catch (error) {
      let rollbackFailed = false;
      if (client && typeof client.getTransactionStatus === 'function' &&
          (client.getTransactionStatus() === 'T' || client.getTransactionStatus() === 'E')) {
        try { await client.query('ROLLBACK'); }
        catch (rollbackError) {
          this.log('checkout_lifecycle_rollback_failed', rollbackError, { checkout_id: checkoutId });
          destroyClient = true;
          rollbackFailed = true;
        }
      }
      if (commitAttempted || rollbackFailed) {
        destroyClient = true;
        try {
          const reconcileClient = await this.db.connect();
          try {
            const reconciled = await findById(reconcileClient, checkoutId);
            const terminal = operation === 'confirm' ? 'confirmed' : 'released';
            if (reconciled && reconciled.inventory_reservation_status === terminal) {
              return await this.response(reconcileClient, reconciled, true);
            }
            if (operation === 'release' && reconciled?.inventory_reservation_status === 'expired') {
              return await this.response(reconcileClient, reconciled, true);
            }
          } finally {
            reconcileClient.release();
          }
        } catch (reconcileError) {
          this.log('checkout_lifecycle_reconciliation_failed', reconcileError, { checkout_id: checkoutId });
        }
        throw new ServiceUnavailableException('Inventory lifecycle outcome harus direkonsiliasi; ulangi operasi dengan checkout_id yang sama');
      }
      if (error instanceof HttpException) throw error;
      this.log(`checkout_inventory_${operation}_failed`, error, { checkout_id: checkoutId });
      throw new ServiceUnavailableException('Inventory reservation lifecycle sementara tidak tersedia');
    } finally {
      if (client && held) {
        try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [identity]); }
        catch (error) { this.log('checkout_lifecycle_unlock_failed', error, { checkout_id: checkoutId }); destroyClient = true; }
      }
      client?.release(destroyClient);
    }
  }

  private async response(client: PoolClient, row: CheckoutRow, idempotent: boolean) {
    const lines = await client.query<{ checkout_details: InventoryDay }>(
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
      await this.locks.release(lock.reservation_id, lock.lock_tokens);
    } catch (releaseError) {
      this.log('checkout_lock_compensation_failed', releaseError, { reservation_id: lock.reservation_id, idempotency_key: idempotencyKey, cause_code: errorCode(cause) });
      try {
        await this.db.query(
          `INSERT INTO checkout_lock_compensations (reservation_id, idempotency_key, lock_tokens_encrypted, last_error_code)
           VALUES ($1, $2, $3, $4) ON CONFLICT (reservation_id) DO NOTHING`,
          [lock.reservation_id, idempotencyKey, this.tokenCrypto.encrypt(lock.lock_tokens), errorCode(releaseError)],
        );
      } catch (queueError) {
        this.log('checkout_compensation_persist_failed', queueError, { reservation_id: lock.reservation_id, idempotency_key: idempotencyKey });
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

function validInventoryResult(request: readonly CheckoutItem[], result: InventoryValidationResult | undefined): result is InventoryValidationResult {
  if (result?.status !== 'validated_and_locked' || !Array.isArray(result.items)) return false;
  const expected = expectedInventoryDays(request);
  if (!expected) return false;
  const actual = new Map<string, InventoryDay>();
  for (const raw of result.items as InventoryDay[]) {
    if (!raw || typeof raw !== 'object' || !['ticket', 'accommodation', 'transport'].includes(raw.item_type) ||
        !isUuid(raw.item_reference_id) || !isDate(raw.visit_date) || !Number.isSafeInteger(raw.quantity) || raw.quantity < 1) return false;
    const hasScheme = Object.hasOwn(raw, 'rental_scheme');
    const keys = Object.keys(raw).sort().join(',');
    const expectedKeys = (raw.item_type === 'transport'
      ? ['item_type', 'item_reference_id', 'visit_date', 'quantity', 'rental_scheme']
      : ['item_type', 'item_reference_id', 'visit_date', 'quantity']).sort().join(',');
    if (keys !== expectedKeys) return false;
    if ((raw.item_type === 'transport' && (!hasScheme || !['with_driver', 'self_drive', 'per_route'].includes(String(raw.rental_scheme)))) ||
        (raw.item_type !== 'transport' && hasScheme)) return false;
    const key = inventoryDayKey(raw);
    if (actual.has(key)) return false;
    actual.set(key, raw);
  }
  if (actual.size !== expected.size) return false;
  for (const [key, expectedLine] of expected) {
    const actualLine = actual.get(key);
    if (!actualLine || actualLine.quantity !== expectedLine.quantity || actualLine.rental_scheme !== expectedLine.rental_scheme) return false;
  }
  return true;
}

function expectedInventoryDays(items: readonly CheckoutItem[]) {
  const expected = new Map<string, InventoryDay>();
  for (const item of items) {
    let item_type: InventoryDay['item_type']; let id: string; let start: string; let end: string; let rental_scheme: InventoryDay['rental_scheme'];
    if (item.item_type === 'ticket') {
      const line: InventoryDay = { item_type: 'ticket', item_reference_id: item.ticket_id.toLowerCase(), visit_date: item.visit_date, quantity: item.quantity };
      const key = inventoryDayKey(line); const current = expected.get(key);
      line.quantity += current?.quantity ?? 0;
      if (!Number.isSafeInteger(line.quantity) || line.quantity > 2_147_483_647) return undefined;
      expected.set(key, line);
      continue;
    } else if (item.item_type === 'accommodation') {
      item_type = 'accommodation'; id = item.room_id; start = item.check_in; end = item.check_out;
    } else {
      item_type = 'transport'; id = item.transport_id; start = item.start_date; end = item.end_date; rental_scheme = item.rental_scheme;
    }
    if (!isUuid(id) || !isDate(start) || !isDate(end) || end <= start) return undefined;
    for (let date = start; date < end; date = addDays(date, 1)) {
      const line: InventoryDay = { item_type, item_reference_id: id.toLowerCase(), visit_date: date, quantity: item.quantity,
        ...(rental_scheme ? { rental_scheme } : {}) };
      const key = inventoryDayKey(line); const current = expected.get(key);
      if (current && current.rental_scheme !== line.rental_scheme) return undefined;
      line.quantity += current?.quantity ?? 0;
      if (!Number.isSafeInteger(line.quantity) || line.quantity > 2_147_483_647) return undefined;
      expected.set(key, line);
    }
  }
  return expected;
}

function inventoryDayKey(item: InventoryDay) {
  return `${item.item_type}:${item.item_reference_id.toLowerCase()}:${item.visit_date}`;
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function errorCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code.slice(0, 64);
  const response = errorResponse(error);
  if (response && typeof response === 'object' && 'code' in response && typeof response.code === 'string') return response.code.slice(0, 64);
  return error instanceof Error ? error.name : 'UNKNOWN';
}

function errorResponse(error: unknown): unknown {
  if (!error || typeof error !== 'object' || !('getResponse' in error) || typeof error.getResponse !== 'function') return undefined;
  try { return error.getResponse(); } catch { return undefined; }
}

function mapInventoryError(error: unknown): HttpException | undefined {
  if (error instanceof HttpException) return error;
  const response = errorResponse(error);
  const status = error && typeof error === 'object' && 'getStatus' in error && typeof error.getStatus === 'function'
    ? Number(error.getStatus())
    : error && typeof error === 'object' && 'statusCode' in error ? Number(error.statusCode)
      : response && typeof response === 'object' && 'statusCode' in response ? Number(response.statusCode) : 0;
  if (status === 400 || status === 422) return new BadRequestException('Inventory menolak request checkout');
  if (status === 404) return new NotFoundException('Inventory tidak ditemukan');
  if (status === 409) return new ConflictException('Inventory tidak tersedia');
  if (status === 429 || status >= 500) return new ServiceUnavailableException('Inventory sementara tidak tersedia');
  return undefined;
}

function isRetryableTransactionError(error: unknown) {
  return error && typeof error === 'object' && 'code' in error && ['40001', '40P01'].includes(String(error.code));
}

function markCommitOutcomeUnknown(error: unknown) {
  const wrapped = new Error('Checkout commit outcome is unknown', { cause: error });
  return markFlag(wrapped, 'commitOutcomeUnknown');
}

function markFlag<T extends object>(value: T, flag: string): T {
  Object.defineProperty(value, flag, { value: true });
  return value;
}

function hasFlag(value: unknown, flag: string) {
  return !!value && typeof value === 'object' && flag in value;
}

function isCommitOutcomeUnknown(value: unknown) { return hasFlag(value, 'commitOutcomeUnknown'); }

async function findByKey(client: PoolClient, userId: string, key: string) {
  const result = await client.query<CheckoutRow>(
    `SELECT id::text AS checkout_id, booking_code, status, expires_at, idempotency_key,
       request_fingerprint, inventory_reservation_id AS reservation_id, inventory_reservation_status,
       inventory_lock_tokens_encrypted AS lock_tokens_encrypted
     FROM bookings WHERE user_id = $1 AND idempotency_key = $2`, [userId, key],
  );
  return result.rows[0];
}

async function findById(client: PoolClient, checkoutId: string, forUpdate = false) {
  const result = await client.query<CheckoutRow>(
    `SELECT id::text AS checkout_id, booking_code, status, expires_at, idempotency_key,
       request_fingerprint, inventory_reservation_id AS reservation_id, inventory_reservation_status,
       inventory_lock_tokens_encrypted AS lock_tokens_encrypted
     FROM bookings WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`, [checkoutId],
  );
  return result.rows[0];
}
