import { BadRequestException } from '@nestjs/common';
import type { CheckoutItem } from '../contracts/checkout.types';

export interface ReserveCheckoutRequest { idempotency_key: string; items: CheckoutItem[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const dateIsValid = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function exactKeys(value: Record<string, unknown>, allowed: string[], index?: number) {
  const unexpected = Object.keys(value).find((key) => !allowed.includes(key));
  if (unexpected) throw new BadRequestException(index === undefined ? `Properti ${unexpected} tidak didukung` : `Properti items[${index}].${unexpected} tidak didukung`);
}

export function validateCheckout(body: unknown): ReserveCheckoutRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Body JSON wajib berupa objek');
  const value = body as Record<string, unknown>;
  exactKeys(value, ['idempotency_key', 'items']);
  if (typeof value.idempotency_key !== 'string' || !/^[\w.-]{8,128}$/.test(value.idempotency_key)) {
    throw new BadRequestException('idempotency_key wajib 8–128 karakter');
  }
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > 20) {
    throw new BadRequestException('items wajib berisi 1–20 item');
  }

  const items = value.items.map((raw, index): CheckoutItem => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException(`items[${index}] tidak valid`);
    const item = raw as Record<string, unknown>;
    const common = ['type', 'itemId', 'quantity'];
    if (item.type !== 'ticket' && item.type !== 'accommodation' && item.type !== 'transport') {
      throw new BadRequestException(`items[${index}].type tidak didukung`);
    }
    if (typeof item.itemId !== 'string' || !UUID.test(item.itemId) ||
        !Number.isInteger(item.quantity) || Number(item.quantity) < 1 || Number(item.quantity) > 500) {
      throw new BadRequestException(`items[${index}] memerlukan UUID itemId dan quantity integer 1–500`);
    }
    const base = { itemId: item.itemId.toLowerCase(), quantity: Number(item.quantity) };
    if (item.type === 'ticket') {
      exactKeys(item, [...common, 'visitDate'], index);
      if (!dateIsValid(item.visitDate)) throw new BadRequestException(`items[${index}].visitDate harus tanggal YYYY-MM-DD valid`);
      return { type: 'ticket', ...base, visitDate: item.visitDate };
    }
    if (item.type === 'accommodation') {
      exactKeys(item, [...common, 'checkInDate', 'checkOutDate'], index);
      if (!dateIsValid(item.checkInDate) || !dateIsValid(item.checkOutDate) || item.checkOutDate <= item.checkInDate) {
        throw new BadRequestException(`items[${index}] memerlukan rentang check-in/check-out yang valid`);
      }
      return { type: 'accommodation', ...base, checkInDate: item.checkInDate, checkOutDate: item.checkOutDate };
    }
    exactKeys(item, [...common, 'startDate', 'duration', 'priceUnit'], index);
    if (!dateIsValid(item.startDate) || !Number.isInteger(item.duration) || Number(item.duration) < 1 || Number(item.duration) > 365 ||
        !['per_hour', 'per_day', 'per_trip'].includes(String(item.priceUnit))) {
      throw new BadRequestException(`items[${index}] memerlukan tanggal, durasi 1–365, dan priceUnit yang valid`);
    }
    return { type: 'transport', ...base, startDate: item.startDate, duration: Number(item.duration), priceUnit: item.priceUnit as 'per_hour' | 'per_day' | 'per_trip' };
  });
  return { idempotency_key: value.idempotency_key, items };
}
