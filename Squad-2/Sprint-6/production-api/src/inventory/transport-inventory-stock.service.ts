import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { isInventoryId, isStock, parseDate } from './inventory-items';
import { dayKey, readUsage } from './inventory.repository';
import { InventoryError, TransportDailyStock } from './inventory.types';
import { lockTransportDays } from './transport-inventory.repository';

export const INVENTORY_PG_POOL = 'PG_POOL';

@Injectable()
export class TransportInventoryStockService {
  constructor(@Optional() @Inject(INVENTORY_PG_POOL) private readonly pool?: Pool) {}

  /** Internal partner operation. The host must supply the authenticated principal, never a body field. */
  async setDailyStock(
    authenticated_user_id: string,
    transport_id: string,
    service_date: string,
    total_units: number,
    is_active: boolean,
  ): Promise<TransportDailyStock> {
    if (!isInventoryId(authenticated_user_id) || !isInventoryId(transport_id) ||
        !isStock(total_units) || typeof is_active !== 'boolean') {
      throw new InventoryError('INVALID_INVENTORY_ITEM', 'Identitas, layanan, stok atau status tidak valid');
    }
    parseDate(service_date, 0);
    if (!this.pool) {
      throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Pool pengelolaan stok belum dikonfigurasi');
    }

    const id = transport_id.toLowerCase();
    const day = { item_reference_id: id, visit_date: service_date };
    const tx = await this.pool.connect();
    let discard = false;
    try {
      await tx.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      // A shared partner lock protects the ownership relation until the update commits.
      const owner = await tx.query(
        `SELECT t.id FROM transport_services t
         JOIN partners p ON p.id = t.partner_id
         JOIN users u ON u.id = p.user_id
         WHERE t.id = $1 AND u.id = $2
         FOR UPDATE OF t FOR SHARE OF p`,
        [id, authenticated_user_id],
      );
      if (!owner.rowCount) {
        throw new InventoryError('TRANSPORT_STOCK_FORBIDDEN', 'Layanan tidak dimiliki pengguna', { transport_id: id });
      }

      await lockTransportDays(tx, [day]);
      const usage = await readUsage(tx, 'transport', [day]);
      const used = usage.get(dayKey(day)) ?? 0;
      if (used > total_units || (!is_active && used > 0)) {
        throw new InventoryError('TRANSPORT_STOCK_IN_USE', 'Stok masih digunakan oleh booking aktif',
          { transport_id: id, service_date, total_units, is_active, used });
      }

      const { rows } = await tx.query<TransportDailyStock>(
        `INSERT INTO transport_inventory_daily
           (transport_id, service_date, total_units, is_active, updated_by_user_id, updated_at)
         VALUES ($1, $2::date, $3, $4, $5, statement_timestamp())
         ON CONFLICT (transport_id, service_date) DO UPDATE
           SET total_units = EXCLUDED.total_units, is_active = EXCLUDED.is_active,
               updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = EXCLUDED.updated_at
         RETURNING transport_id, to_char(service_date, 'YYYY-MM-DD') AS service_date,
                   total_units, is_active, updated_by_user_id, updated_at`,
        [id, service_date, total_units, is_active, authenticated_user_id],
      );
      if (!rows[0]) throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Perubahan stok tidak tersimpan');
      await tx.query('COMMIT');
      return rows[0];
    } catch (error) {
      try {
        await tx.query('ROLLBACK');
      } catch {
        discard = true;
      }
      throw error;
    } finally {
      tx.release(discard);
    }
  }
}
