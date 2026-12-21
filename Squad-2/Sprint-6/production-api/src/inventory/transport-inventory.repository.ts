import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { isStock } from './inventory-items';
import { DayReference, dayKey, dayParameters, InventoryRepository } from './inventory.repository';
import { InventoryDay, InventoryError } from './inventory.types';

interface DailyRow {
  transport_id: string;
  service_date: string;
  total_units: number;
  is_active: boolean;
}

// Both checkout and capacity changes lock transport_services first, even for missing dates.
export async function lockTransportDays(tx: PoolClient, days: readonly DayReference[]) {
  try {
    const { rows } = await tx.query<DailyRow>(
      `SELECT d.transport_id, to_char(d.service_date, 'YYYY-MM-DD') AS service_date,
              d.total_units, d.is_active
       FROM transport_inventory_daily d
       JOIN unnest($1::uuid[], $2::date[]) AS requested(id, day)
         ON d.transport_id = requested.id AND d.service_date = requested.day
       ORDER BY d.transport_id, d.service_date FOR UPDATE OF d`,
      dayParameters(days),
    );
    return new Map(rows.map(row => [row.transport_id + ':' + row.service_date, row]));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === '42P01') {
      throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Tabel stok harian belum tersedia');
    }
    throw error;
  }
}

@Injectable()
export class TransportInventoryRepository extends InventoryRepository {
  protected async lockStock(tx: PoolClient, ids: string[], items: InventoryDay[]) {
    // Optional catalog fields can restrict eligibility. Capacity comes only from daily rows.
    const { rows } = await tx.query<{
      id: string; rental_scheme: string; active: boolean | null; price_unit: string | null; daily_price: number | null;
    }>(
      `SELECT t.id, t.rental_scheme,
              CASE WHEN to_jsonb(t) ? 'is_active' THEN to_jsonb(t)->'is_active' ELSE 'true'::jsonb END AS active,
              to_jsonb(t)->>'price_unit' AS price_unit,
              CASE WHEN NOT (to_jsonb(t) ? 'price_unit')
                   THEN to_jsonb(t)->'price_per_day' END AS daily_price
       FROM transport_services t WHERE t.id = ANY($1::uuid[])
       ORDER BY t.id FOR UPDATE OF t`,
      [ids],
    );
    const services = new Map(rows.map(row => [row.id, row]));
    for (const item of items) {
      const service = services.get(item.item_reference_id);
      if (!service) throw new InventoryError('INVENTORY_NOT_FOUND', 'Layanan tidak ditemukan', { ...item });
      if (service.active !== true) {
        throw new InventoryError('INVENTORY_INACTIVE', 'Layanan tidak aktif', { ...item });
      }
      if (item.rental_scheme !== service.rental_scheme) {
        throw new InventoryError('RENTAL_SCHEME_MISMATCH', 'Skema sewa tidak sesuai layanan', { ...item });
      }
      const dailyTariff = service.price_unit === null && service.rental_scheme !== 'per_route' &&
        service.daily_price != null && Number.isFinite(service.daily_price) && service.daily_price >= 0;
      if (service.price_unit !== 'per_day' && !dailyTariff) {
        throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Sewa harian tidak terverifikasi', { ...item });
      }
    }

    const daily = await lockTransportDays(tx, items);
    const stock = new Map<string, number>();
    for (const item of items) {
      const key = dayKey(item);
      const row = daily.get(key);
      if (!row || !isStock(row.total_units) || typeof row.is_active !== 'boolean') {
        throw new InventoryError('TRANSPORT_STOCK_UNAVAILABLE', 'Stok harian belum tersedia atau tidak valid', { ...item });
      }
      if (!row.is_active) {
        throw new InventoryError('INVENTORY_INACTIVE', 'Tanggal layanan tidak aktif', { ...item });
      }
      stock.set(key, row.total_units);
    }
    return stock;
  }
}
