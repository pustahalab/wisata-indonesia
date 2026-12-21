import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { InventoryRepository } from './inventory.repository';

@Injectable()
export class AccommodationInventoryRepository extends InventoryRepository {
  protected async lockStock(tx: PoolClient, ids: string[]) {
    const { rows } = await tx.query<{ id: string; total_stock: number }>(
      `SELECT r.id, r.total_stock
       FROM accommodation_rooms r
       JOIN accommodations a ON a.id = r.accommodation_id
       WHERE r.id = ANY($1::uuid[])
       ORDER BY r.id FOR UPDATE OF r`,
      [ids],
    );
    return new Map(rows.map(row => [row.id, row.total_stock]));
  }
}
