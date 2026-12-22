import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { CheckoutItem, InventoryLockPort, InventoryLockResult } from '../contracts/checkout.types';

@Injectable()
export class InventoryLockAdapter implements InventoryLockPort {
  constructor(
    private readonly baseUrl = process.env.INVENTORY_LOCK_API_URL,
    private readonly request: typeof fetch = fetch,
  ) {}

  async acquire(user_id: string, items: readonly CheckoutItem[]): Promise<InventoryLockResult> {
    if (!this.baseUrl) throw new ServiceUnavailableException('Inventory lock URL belum dikonfigurasi');
    const lockItems = items.flatMap(toSquad5Items);
    const result = await this.call('lock', { userId: user_id, items: lockItems });
    const data = result.data as Record<string, unknown> | undefined;
    if (typeof data?.reservationId !== 'string' || typeof data.expiresAt !== 'string' || !Array.isArray(data.locks)) {
      throw new ServiceUnavailableException('Respons inventory lock tidak sesuai kontrak Squad 5');
    }
    const lock_tokens = data.locks.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const entry = raw as Record<string, unknown>;
      return typeof entry.key === 'string' && typeof entry.lockToken === 'string' ? [{ key: entry.key, lock_token: entry.lockToken }] : [];
    });
    if (!lock_tokens.length || lock_tokens.length !== data.locks.length) throw new ServiceUnavailableException('Respons inventory lock kehilangan token');
    return { reservation_id: data.reservationId, expires_at: data.expiresAt, lock_tokens };
  }

  async release(reservation_id: string, lock_tokens: InventoryLockResult['lock_tokens']) {
    await this.lifecycle('release', reservation_id, lock_tokens, 'ALREADY_RELEASED');
  }

  async confirm(reservation_id: string, lock_tokens: InventoryLockResult['lock_tokens']) {
    await this.lifecycle('confirm', reservation_id, lock_tokens, 'ALREADY_CONFIRMED');
  }

  private async lifecycle(path: 'confirm' | 'release', reservation_id: string, lock_tokens: InventoryLockResult['lock_tokens'], alreadyDone: string) {
    const result = await this.call(path, { reservationId: reservation_id, lockTokens: lock_tokens.map(({ key, lock_token }) => ({ key, lockToken: lock_token })) }, [alreadyDone]);
    return result;
  }

  private async call(path: string, body: unknown, successCodes: string[] = []) {
    if (!this.baseUrl) throw new ServiceUnavailableException('Inventory lock URL belum dikonfigurasi');
    let response: Response;
    try {
      response = await this.request(`${this.baseUrl.replace(/\/$/, '')}/api/v1/inventory/${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new ServiceUnavailableException('Inventory lock tidak dapat dijangkau');
    }
    let payload: Record<string, unknown> = {};
    try { payload = await response.json() as Record<string, unknown>; } catch { /* malformed dependency response */ }
    const code = typeof payload.code === 'string' ? payload.code : '';
    if (response.ok || successCodes.includes(code)) return payload;
    if (response.status === 400) throw new BadRequestException('Inventory lock menolak format item');
    if ([403, 404, 409].includes(response.status)) throw new ConflictException('Inventory tidak tersedia atau reservation sudah kedaluwarsa');
    throw new ServiceUnavailableException('Inventory lock mengalami kegagalan');
  }
}

function toSquad5Items(item: CheckoutItem) {
  if (item.item_type === 'ticket') return [{ itemType: 'ticket', itemId: item.ticket_id, date: item.visit_date, quantity: item.quantity }];
  if (item.item_type === 'accommodation') {
    return eachDay(item.check_in, item.check_out).map((date) => ({ itemType: 'accommodation', itemId: item.room_id, date, quantity: item.quantity }));
  }
  if (item.price_unit !== 'per_day') throw new BadRequestException('Squad 5 belum mendukung satuan transport selain per_day');
  return eachDay(item.start_date, item.end_date).map((date) => ({ itemType: 'transport', itemId: item.transport_id, date, quantity: item.quantity }));
}

function eachDay(start: string, end: string) {
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
  if (days < 1 || days > 365) throw new BadRequestException('Rentang inventory harus 1–365 hari');
  return Array.from({ length: days }, (_, offset) => addDays(start, offset));
}

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
