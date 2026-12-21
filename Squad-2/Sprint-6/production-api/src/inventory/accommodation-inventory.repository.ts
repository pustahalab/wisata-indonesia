import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { InventoryRepository, dayKey } from './inventory.repository';
import { InventoryDay, InventoryError } from './inventory.types';

@Injectable()
export class AccommodationInventoryRepository extends InventoryRepository {
  protected async lockStock(tx: PoolClient, ids: string[], items: InventoryDay[]) {
    const { rows } = await tx.query<{ id: string; total_stock: number }>(
      `SELECT r.id, r.total_stock
       FROM accommodation_rooms r
       JOIN accommodations a ON a.id = r.accommodation_id
       WHERE r.id = ANY($1::uuid[])
       ORDER BY r.id FOR UPDATE OF r`,
      [ids],
    );
    const rooms = new Map(rows.map(row => [row.id, row]));
    const stock = new Map<string, number>();
    for (const item of items) {
      const room = rooms.get(item.item_reference_id);
      if (!room) throw new InventoryError('INVENTORY_NOT_FOUND', 'Kamar tidak ditemukan', { ...item });
      stock.set(dayKey(item), room.total_stock);
    }
    return stock;
  }
}
