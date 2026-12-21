import { BadRequestException } from '@nestjs/common';
import type { CheckoutItem } from '../contracts/checkout.types';

export interface ReserveCheckoutRequest { idempotency_key: string; items: CheckoutItem[] }

export function validateCheckout(body: unknown): ReserveCheckoutRequest {
  if (!body || typeof body !== 'object') throw new BadRequestException('Body JSON wajib berupa objek');
  const value = body as Record<string, unknown>;
  if (typeof value.idempotency_key !== 'string' || !/^[\w.-]{8,128}$/.test(value.idempotency_key)) {
    throw new BadRequestException('idempotency_key wajib 8–128 karakter');
  }
  if (!Array.isArray(value.items) || value.items.length < 1 || value.items.length > 20) {
    throw new BadRequestException('items wajib berisi 1–20 item');
  }
  for (const [index, raw] of value.items.entries()) {
    if (!raw || typeof raw !== 'object') throw new BadRequestException(`items[${index}] tidak valid`);
    const item = raw as Record<string, unknown>;
    if (!['ticket', 'accommodation', 'transport'].includes(String(item.type)) ||
        typeof item.itemId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.itemId) ||
        !Number.isInteger(item.quantity) || Number(item.quantity) < 1 || Number(item.quantity) > 500) {
      throw new BadRequestException(`items[${index}] memerlukan type, UUID itemId, dan quantity 1–500`);
    }
    const dates = item.type === 'ticket' ? [item.visitDate] : item.type === 'accommodation' ? [item.checkInDate, item.checkOutDate] : [item.startDate];
    if (!dates.every(isDate)) throw new BadRequestException(`Tanggal items[${index}] harus YYYY-MM-DD valid`);
    if (item.type === 'accommodation' && String(item.checkOutDate) <= String(item.checkInDate)) {
      throw new BadRequestException('checkOutDate harus setelah checkInDate');
    }
    if (item.type === 'transport' && (!Number.isInteger(item.duration) || Number(item.duration) < 1 || !['per_hour', 'per_day', 'per_trip'].includes(String(item.priceUnit)))) {
      throw new BadRequestException(`Durasi atau priceUnit items[${index}] tidak valid`);
    }
  }
  return { idempotency_key: value.idempotency_key, items: value.items as CheckoutItem[] };
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
