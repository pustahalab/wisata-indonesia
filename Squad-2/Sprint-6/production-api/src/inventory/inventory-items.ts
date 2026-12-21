import { InventoryDay, InventoryError, InventoryItem } from './inventory.types';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const dayMs = 86_400_000;
const maxExpandedDays = 10_000;
const maxQuantity = 2_147_483_647;
const typeOrder = { ticket: 0, accommodation: 1, transport: 2 };
const jakarta = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' });

export function isInventoryId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

export function isStock(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maxQuantity;
}

function invalid(index: number, message: string): never {
  throw new InventoryError('INVALID_INVENTORY_ITEM', message, { index });
}

export function parseDate(value: string, index: number, today = jakarta.format(new Date())): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < today) {
    invalid(index, 'Tanggal wajib YYYY-MM-DD dan tidak boleh sudah lewat');
  }
  const time = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    invalid(index, 'Tanggal kalender tidak valid');
  }
  return time;
}

// Same-day demand must include partially overlapping ranges, not just identical ones.
export function normalizeItems(items: readonly InventoryItem[]): InventoryDay[] {
  if (!Array.isArray(items) || !items.length) {
    throw new InventoryError('INVALID_INVENTORY_ITEM', 'Minimal satu item diperlukan');
  }
  const today = jakarta.format(new Date());
  const days = new Map<string, InventoryDay>();
  let expanded = 0;
  for (const [index, item] of items.entries()) {
    if (!item || !isStock(item.quantity) || item.quantity === 0) {
      invalid(index, 'Jumlah wajib bilangan bulat positif dalam batas integer PostgreSQL');
    }

    let id: string;
    let start: number;
    let end: number;
    switch (item.item_type) {
      case 'ticket':
        id = item.ticket_id;
        start = parseDate(item.visit_date, index, today);
        end = start + dayMs;
        break;
      case 'accommodation':
        id = item.room_id;
        start = parseDate(item.check_in, index, today);
        end = parseDate(item.check_out, index, today);
        break;
      case 'transport':
        if (item.price_unit !== 'per_day' ||
            !['with_driver', 'self_drive', 'per_route'].includes(item.rental_scheme)) {
          invalid(index, 'Skema sewa tidak valid atau satuan bukan per_day');
        }
        id = item.transport_id;
        start = parseDate(item.start_date, index, today);
        end = parseDate(item.end_date, index, today);
        break;
      default:
        invalid(index, 'Jenis item tidak didukung');
    }

    if (!isInventoryId(id)) invalid(index, 'ID inventory wajib UUID');
    if (end <= start) invalid(index, 'Tanggal akhir harus setelah tanggal awal');
    expanded += (end - start) / dayMs;
    if (expanded > maxExpandedDays) invalid(index, 'Terlalu banyak hari inventory');

    const ref = id.toLowerCase();
    for (let time = start; time < end; time += dayMs) {
      const date = new Date(time).toISOString().slice(0, 10);
      const key = [item.item_type, ref, date].join(':');
      const existing = days.get(key);
      const quantity = (existing?.quantity ?? 0) + item.quantity;
      if (quantity > maxQuantity) invalid(index, 'Jumlah gabungan melebihi batas integer PostgreSQL');
      const line: InventoryDay = { item_type: item.item_type, item_reference_id: ref, visit_date: date, quantity };
      if (item.item_type === 'transport') {
        if (existing && existing.rental_scheme !== item.rental_scheme) {
          invalid(index, 'Skema sewa bertentangan untuk kendaraan dan tanggal yang sama');
        }
        line.rental_scheme = item.rental_scheme;
      }
      days.set(key, line);
    }
  }
  return [...days.values()].sort((a, b) =>
    typeOrder[a.item_type] - typeOrder[b.item_type] ||
    a.item_reference_id.localeCompare(b.item_reference_id) || a.visit_date.localeCompare(b.visit_date));
}
