import type { PoolClient } from 'pg';
import { InventoryDay, InventoryError } from './inventory.types';

export abstract class InventoryRepository {
  protected abstract lockStock(tx: PoolClient, ids: string[], items: InventoryDay[]): Promise<Map<string, number>>;

  async validate(tx: PoolClient, items: InventoryDay[]): Promise<void> {
    if (!items.length) return;
    const ids = [...new Set(items.map(item => item.item_reference_id))].sort();
    const stock = await this.lockStock(tx, ids, items);
    for (const id of ids) {
      const capacity = stock.get(id);
      const details = { item_type: items[0].item_type, item_reference_id: id };
      if (capacity === undefined) {
        throw new InventoryError('INVENTORY_NOT_FOUND', 'Inventory tidak ditemukan', details);
      }
      if (!Number.isSafeInteger(capacity) || capacity < 0) {
        throw new InventoryError('INVENTORY_DATA_UNAVAILABLE', 'Stok tidak valid', details);
      }
    }

    // A separate statement sees the previous lock holder's commit at READ COMMITTED.
    const result = await tx.query<{ id: string; day: string; used: string }>(
      `SELECT bi.item_reference_id::text AS id, to_char(bi.visit_date, 'YYYY-MM-DD') AS day,
              SUM(bi.quantity) AS used
       FROM unnest($1::uuid[], $2::date[]) AS requested(id, day)
       JOIN booking_items bi ON bi.item_reference_id = requested.id AND bi.visit_date = requested.day
       JOIN bookings b ON b.id = bi.booking_id
       WHERE bi.item_type = $3
         AND (b.status IN ('paid', 'confirmed', 'completed')
              OR (b.status = 'unpaid' AND b.expires_at > statement_timestamp()))
       GROUP BY bi.item_reference_id, bi.visit_date`,
      [items.map(i => i.item_reference_id), items.map(i => i.visit_date), items[0].item_type],
    );
    const usage = new Map(result.rows.map(row => [row.id + ':' + row.day, Number(row.used)]));
    for (const item of items) {
      const used = usage.get(item.item_reference_id + ':' + item.visit_date) ?? 0;
      if (!Number.isSafeInteger(used) || used < 0) {
        throw new InventoryError('INVENTORY_DATA_UNAVAILABLE', 'Jumlah terpesan tidak valid', { ...item });
      }
      const available = Math.max(0, stock.get(item.item_reference_id)! - used);
      if (item.quantity > available) {
        throw new InventoryError('INSUFFICIENT_INVENTORY', 'Stok tidak mencukupi', { ...item, available });
      }
    }
  }
}
