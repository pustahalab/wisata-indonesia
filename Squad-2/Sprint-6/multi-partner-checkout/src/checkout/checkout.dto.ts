import { BadRequestException } from '@nestjs/common';
import type { CheckoutItem, RentalScheme } from '../contracts/checkout.types';

export interface ReserveCheckoutRequest { idempotency_key: string; items: CheckoutItem[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jakarta = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' });

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value && value >= jakarta.format(new Date());
}

function daysBetween(start: string, end: string) {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
}

function exactKeys(value: Record<string, unknown>, allowed: string[], index?: number) {
  const unexpected = Object.keys(value).find((key) => !allowed.includes(key));
  if (unexpected) throw new BadRequestException(index === undefined ? `Properti ${unexpected} tidak didukung` : `Properti items[${index}].${unexpected} tidak didukung`);
}

function validCommon(item: Record<string, unknown>) {
  return Number.isSafeInteger(item.quantity) && Number(item.quantity) > 0 && Number(item.quantity) <= 500;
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
    if (!validCommon(item)) throw new BadRequestException(`items[${index}] memerlukan UUID inventory dan quantity integer 1–500`);
    const quantity = Number(item.quantity);
    if (item.item_type === 'ticket') {
      exactKeys(item, ['item_type', 'ticket_id', 'visit_date', 'quantity'], index);
      if (typeof item.ticket_id !== 'string' || !UUID.test(item.ticket_id) || !isDate(item.visit_date)) {
        throw new BadRequestException(`items[${index}] memerlukan ticket_id UUID dan visit_date valid`);
      }
      return { item_type: 'ticket', ticket_id: item.ticket_id.toLowerCase(), visit_date: item.visit_date, quantity };
    }
    if (item.item_type === 'accommodation') {
      exactKeys(item, ['item_type', 'room_id', 'check_in', 'check_out', 'quantity'], index);
      if (typeof item.room_id !== 'string' || !UUID.test(item.room_id) || !isDate(item.check_in) || !isDate(item.check_out) ||
          item.check_out <= item.check_in || daysBetween(item.check_in, item.check_out) > 365) {
        throw new BadRequestException(`items[${index}] memerlukan room_id dan rentang check_in/check_out valid (maksimal 365 malam)`);
      }
      return { item_type: 'accommodation', room_id: item.room_id.toLowerCase(), check_in: item.check_in, check_out: item.check_out, quantity };
    }
    if (item.item_type === 'transport') {
      exactKeys(item, ['item_type', 'transport_id', 'rental_scheme', 'price_unit', 'start_date', 'end_date', 'quantity'], index);
      if (typeof item.transport_id !== 'string' || !UUID.test(item.transport_id) ||
          !['with_driver', 'self_drive', 'per_route'].includes(String(item.rental_scheme)) || item.price_unit !== 'per_day' ||
          !isDate(item.start_date) || !isDate(item.end_date) || item.end_date <= item.start_date || daysBetween(item.start_date, item.end_date) > 365) {
        throw new BadRequestException(`items[${index}] memerlukan transport_id, rental_scheme, price_unit per_day, dan rentang tanggal valid`);
      }
      return {
        item_type: 'transport', transport_id: item.transport_id.toLowerCase(), rental_scheme: item.rental_scheme as RentalScheme,
        price_unit: 'per_day', start_date: item.start_date, end_date: item.end_date, quantity,
      };
    }
    throw new BadRequestException(`items[${index}].item_type tidak didukung`);
  });
  return { idempotency_key: value.idempotency_key, items };
}
