import { BadRequestException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { INVENTORY_LOCK, INVENTORY_VALIDATION, type CheckoutItem, type InventoryLockPort, type InventoryValidationPort } from '../contracts/checkout.types';
import { validateCheckout } from './checkout.dto';

@Injectable()
export class CheckoutService {
  constructor(
    @Inject('PG_POOL') private readonly db: Pool,
    @Inject(INVENTORY_VALIDATION) private readonly inventory: InventoryValidationPort,
    @Inject(INVENTORY_LOCK) private readonly locks: InventoryLockPort,
  ) {}

  async reserve(userId: string, body: unknown) {
    if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) throw new BadRequestException('Identitas pengguna terautentikasi tidak valid');
    const request = validateCheckout(body);
    const prior = await this.findExisting(userId, request.idempotency_key);
    if (prior) return { ...prior, idempotent: true };

    const lock = await this.locks.acquire(userId, request.items);
    let client: PoolClient | undefined;
    try {
      client = await this.db.connect();
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${userId}:${request.idempotency_key}`]);
      const existing = await client.query(`SELECT id::text AS checkout_id, status, expires_at FROM bookings WHERE user_id = $1 AND idempotency_key = $2`, [userId, request.idempotency_key]);
      if (existing.rowCount) {
        await client.query('COMMIT');
        await this.locks.release(lock.reservationId, lock.lockTokens).catch(() => undefined);
        return { ...existing.rows[0], idempotent: true };
      }

      const validated = await this.inventory.validateAndReserve(client, request.items);
      if (!validated?.success || validated.items.length !== request.items.length) throw new ServiceUnavailableException('Inventory validation tidak mengembalikan hasil lengkap');
      const inserted = await client.query<{ checkout_id: string; booking_code: string; status: string; expires_at: string }>(
        `INSERT INTO bookings (booking_code, user_id, total_amount, status, expires_at, idempotency_key)
         VALUES ($1, $2, 0, 'unpaid', $3, $4)
         RETURNING id::text AS checkout_id, booking_code, status, expires_at`,
        [`NG-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`, userId, lock.expiresAt, request.idempotency_key],
      );
      const checkout = inserted.rows[0];
      for (const item of validated.items) {
        await client.query(
          `INSERT INTO booking_items (booking_id, item_type, item_reference_id, visit_date, quantity, price_per_unit, subtotal, checkout_details)
           VALUES ($1, $2, $3, $4::date, $5, 0, 0, $6::jsonb)`,
          [checkout.checkout_id, item.type, item.itemId, primaryDate(item), item.quantity, JSON.stringify(item)],
        );
      }
      await client.query('COMMIT');
      return { ...checkout, reservation_id: lock.reservationId, items: validated.items, idempotent: false, payment_ready: false };
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined);
      await this.locks.release(lock.reservationId, lock.lockTokens).catch(() => undefined);
      throw error;
    } finally {
      client?.release();
    }
  }

  private async findExisting(userId: string, key: string) {
    const result = await this.db.query(`SELECT id::text AS checkout_id, booking_code, status, expires_at FROM bookings WHERE user_id = $1 AND idempotency_key = $2`, [userId, key]);
    return result.rows[0];
  }
}

function primaryDate(item: CheckoutItem): string {
  return item.type === 'ticket' ? item.visitDate : item.type === 'accommodation' ? item.checkInDate : item.startDate;
}
