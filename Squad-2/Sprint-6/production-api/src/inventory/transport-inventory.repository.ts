import { Inject, Injectable, Optional } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { InventoryRepository } from './inventory.repository';
import { InventoryDay, InventoryError } from './inventory.types';

// Enable only after Squad 3's #28 stock is verified as gross daily fleet size.
export const VERIFIED_DAILY_TRANSPORT_STOCK = Symbol('VERIFIED_DAILY_TRANSPORT_STOCK');

@Injectable()
export class TransportInventoryRepository extends InventoryRepository {
  constructor(@Optional() @Inject(VERIFIED_DAILY_TRANSPORT_STOCK) private readonly verified = false) {
    super();
  }

  protected async lockStock(tx: PoolClient, ids: string[], items: InventoryDay[]) {
    if (this.verified !== true) {
      throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Sumber stok kendaraan belum diverifikasi', { ids });
    }
    // An explicit price_unit (even NULL) overrides the daily-only Squad 3 schema.
    const { rows } = await tx.query<{
      id: string; rental_scheme: string; units: number | null; active: boolean | null;
      price_unit: string | null; daily_price: number | null;
    }>(
      `SELECT t.id, t.rental_scheme, to_jsonb(t)->'available_units' AS units,
              to_jsonb(t)->'is_active' AS active,
              to_jsonb(t)->>'price_unit' AS price_unit,
              CASE WHEN NOT (to_jsonb(t) ? 'price_unit')
                   THEN to_jsonb(t)->'price_per_day' END AS daily_price
       FROM transport_services t WHERE t.id = ANY($1::uuid[])
       ORDER BY t.id FOR UPDATE OF t`,
      [ids],
    );
    const services = new Map(rows.map(row => [row.id, row]));
    const stock = new Map<string, number>();
    for (const item of items) {
      const service = services.get(item.item_reference_id);
      if (!service) throw new InventoryError('INVENTORY_NOT_FOUND', 'Layanan tidak ditemukan', { ...item });
      if (service.units == null || !Number.isSafeInteger(service.units) || service.units < 0 || service.units > 2_147_483_647 ||
          typeof service.active !== 'boolean') {
        throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Data unit kendaraan tidak valid', { ...item });
      }
      if (service.active !== true) {
        throw new InventoryError('INVENTORY_INACTIVE', 'Layanan tidak aktif', { ...item });
      }
      if (item.rental_scheme !== service.rental_scheme) {
        throw new InventoryError('RENTAL_SCHEME_MISMATCH', 'Skema sewa tidak sesuai layanan', { ...item });
      }
      const dailyTariff = service.rental_scheme !== 'per_route' && service.daily_price != null &&
        Number.isFinite(service.daily_price) && service.daily_price >= 0;
      if (service.price_unit !== 'per_day' && !dailyTariff) {
        throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Sewa harian tidak terverifikasi', { ...item });
      }
      stock.set(service.id, service.units);
    }
    return stock;
  }
}
