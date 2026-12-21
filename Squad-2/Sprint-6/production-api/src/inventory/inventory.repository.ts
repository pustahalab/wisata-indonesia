import type { PoolClient } from 'pg';
import { isStock } from './inventory-items';
import { InventoryDay, InventoryError } from './inventory.types';

export type DayReference = Pick<InventoryDay, 'item_reference_id' | 'visit_date'>;

export function dayKey(item: DayReference): string {
  return item.item_reference_id + ':' + item.visit_date;
}

// Keep repeated IDs for different dates. PostgreSQL unnest pairs arrays by position.
export function dayParameters(items: readonly DayReference[]): [string[], string[]] {
  return [items.map(i => i.item_reference_id), items.map(i => i.visit_date)];
}

// Always run as a separate statement after acquiring the master and applicable daily locks.
export async function readUsage(
  tx: PoolClient, item_type: InventoryDay['item_type'], items: readonly DayReference[],
): Promise<Map<string, number>> {
  const requested = new Map(items.map(item => [dayKey(item), item]));
  const result = await tx.query<{ id: string; day: string; used: string }>(
    `SELECT bi.item_reference_id::text AS id, to_char(bi.visit_date, 'YYYY-MM-DD') AS day,
            SUM(bi.quantity)::text AS used
     FROM unnest($1::uuid[], $2::date[]) AS requested(id, day)
     JOIN booking_items bi ON bi.item_reference_id = requested.id AND bi.visit_date = requested.day
     JOIN bookings b ON b.id = bi.booking_id
     WHERE bi.item_type = $3
       AND (b.status IN ('paid', 'confirmed', 'completed')
            OR (b.status = 'unpaid' AND b.expires_at > statement_timestamp()))
     GROUP BY bi.item_reference_id, bi.visit_date`,
    [...dayParameters([...requested.values()]), item_type],
  );
  const usage = new Map<string, number>();
  for (const row of result.rows) {
    const key = row.id + ':' + row.day;
    const item = requested.get(key);
    const used = typeof row.used === 'string' && /^\d+$/.test(row.used) ? Number(row.used) : NaN;
    if (!item || usage.has(key) || !isStock(used)) {
      throw new InventoryError('INVENTORY_DATA_UNAVAILABLE', 'Jumlah terpesan tidak valid', { item_type, ...item });
    }
    usage.set(key, used);
  }
  return usage;
}

export abstract class InventoryRepository {
  protected abstract lockStock(tx: PoolClient, ids: string[], items: InventoryDay[]): Promise<Map<string, number>>;

  async validate(tx: PoolClient, items: InventoryDay[]): Promise<void> {
    if (!items.length) return;
    const ids = [...new Set(items.map(item => item.item_reference_id))].sort();
    const stock = await this.lockStock(tx, ids, items);
    for (const item of items) {
      const key = dayKey(item);
      if (!stock.has(key)) {
        const code = item.item_type === 'transport' ? 'TRANSPORT_STOCK_UNAVAILABLE' : 'INVENTORY_NOT_FOUND';
        throw new InventoryError(code, 'Stok belum dikonfigurasi', { ...item });
      }
      if (!isStock(stock.get(key))) {
        throw new InventoryError('INVENTORY_DATA_UNAVAILABLE', 'Stok tidak valid', { ...item });
      }
    }
    const usage = await readUsage(tx, items[0].item_type, items);
    for (const item of items) {
      const key = dayKey(item);
      const available = Math.max(0, stock.get(key)! - (usage.get(key) ?? 0));
      if (item.quantity > available) {
        throw new InventoryError('INSUFFICIENT_INVENTORY', 'Stok tidak mencukupi', { ...item, available });
      }
    }
  }
}
