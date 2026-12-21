import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { AccommodationInventoryRepository } from './accommodation-inventory.repository';
import { normalizeItems } from './inventory-items';
import { InventoryError, InventoryItem, InventoryValidationResult } from './inventory.types';
import { TicketInventoryRepository } from './ticket-inventory.repository';
import { TransportInventoryRepository } from './transport-inventory.repository';

@Injectable()
export class InventoryValidationService {
  constructor(
    private readonly tickets: TicketInventoryRepository,
    private readonly rooms: AccommodationInventoryRepository,
    private readonly transport: TransportInventoryRepository,
  ) {}

  /** Caller owns the open transaction and must persist the returned daily lines before commit. */
  async validateAndReserve(tx: PoolClient, items: readonly InventoryItem[]): Promise<InventoryValidationResult> {
    const days = normalizeItems(items);
    if (typeof tx?.getTransactionStatus !== 'function' || tx.getTransactionStatus() !== 'T') {
      throw new InventoryError('INVENTORY_TRANSACTION_REQUIRED', 'PoolClient wajib berada dalam transaksi aktif');
    }
    const { rows } = await tx.query<{ isolation: string }>(
      'SELECT current_setting($1) AS isolation', ['transaction_isolation'],
    );
    if (!['read committed', 'serializable'].includes(rows[0]?.isolation)) {
      throw new InventoryError('INVENTORY_TRANSACTION_REQUIRED', 'Gunakan READ COMMITTED atau SERIALIZABLE');
    }

    // All writers must follow this table order, then ascending UUID within each table.
    await this.tickets.validate(tx, days.filter(i => i.item_type === 'ticket'));
    await this.rooms.validate(tx, days.filter(i => i.item_type === 'accommodation'));
    await this.transport.validate(tx, days.filter(i => i.item_type === 'transport'));
    return { status: 'validated_and_locked', items: days };
  }
}
