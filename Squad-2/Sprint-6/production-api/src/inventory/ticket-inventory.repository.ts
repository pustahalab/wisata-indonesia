import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { InventoryRepository, dayKey } from './inventory.repository';
import { InventoryDay, InventoryError } from './inventory.types';

@Injectable()
export class TicketInventoryRepository extends InventoryRepository {
  protected async lockStock(tx: PoolClient, ids: string[], items: InventoryDay[]) {
    const { rows } = await tx.query<{ id: string; daily_quota: number; is_active: boolean; day_type: string }>(
      `SELECT id, daily_quota, is_active, day_type
       FROM destination_tickets WHERE id = ANY($1::uuid[])
       ORDER BY id FOR UPDATE`,
      [ids],
    );
    const tickets = new Map(rows.map(row => [row.id, row]));
    const stock = new Map<string, number>();
    for (const item of items) {
      const ticket = tickets.get(item.item_reference_id);
      if (!ticket) throw new InventoryError('INVENTORY_NOT_FOUND', 'Tiket tidak ditemukan', { ...item });
      if (ticket.is_active !== true) throw new InventoryError('INVENTORY_INACTIVE', 'Tiket tidak aktif', { ...item });
      const dow = new Date(item.visit_date).getUTCDay();
      if (ticket.day_type !== (dow === 0 || dow === 6 ? 'weekend' : 'weekday')) {
        throw new InventoryError('TICKET_DAY_MISMATCH', 'Tiket tidak berlaku pada hari tersebut', { ...item });
      }
      stock.set(dayKey(item), ticket.daily_quota);
    }
    return stock;
  }
}
