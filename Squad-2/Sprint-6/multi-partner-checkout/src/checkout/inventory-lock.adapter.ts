import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { CheckoutItem, InventoryLockPort, InventoryLockResult } from '../contracts/checkout.types';

@Injectable()
export class InventoryLockAdapter implements InventoryLockPort {
  constructor(
    private readonly baseUrl = process.env.INVENTORY_LOCK_API_URL,
    private readonly request: typeof fetch = fetch,
  ) {}

  async acquire(userId: string, items: CheckoutItem[]): Promise<InventoryLockResult> {
    if (!this.baseUrl) throw new ServiceUnavailableException('Inventory lock URL belum dikonfigurasi');
    const lockItems = items.flatMap(toSquad5Items);
    const result = await this.call('lock', { userId, items: lockItems });
    const data = result.data as Record<string, unknown> | undefined;
    if (typeof data?.reservationId !== 'string' || typeof data.expiresAt !== 'string' || !Array.isArray(data.locks)) {
      throw new ServiceUnavailableException('Respons inventory lock tidak sesuai kontrak Squad 5');
    }
    const lockTokens = data.locks.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const entry = raw as Record<string, unknown>;
      return typeof entry.key === 'string' && typeof entry.lockToken === 'string' ? [{ key: entry.key, lockToken: entry.lockToken }] : [];
    });
    if (!lockTokens.length || lockTokens.length !== data.locks.length) throw new ServiceUnavailableException('Respons inventory lock kehilangan token');
    return { reservationId: data.reservationId, expiresAt: data.expiresAt, lockTokens };
  }

  async release(reservationId: string, lockTokens: InventoryLockResult['lockTokens']) {
    await this.lifecycle('release', reservationId, lockTokens, 'ALREADY_RELEASED');
  }

  async confirm(reservationId: string, lockTokens: InventoryLockResult['lockTokens']) {
    await this.lifecycle('confirm', reservationId, lockTokens, 'ALREADY_CONFIRMED');
  }

  private async lifecycle(path: 'confirm' | 'release', reservationId: string, lockTokens: InventoryLockResult['lockTokens'], alreadyDone: string) {
    const result = await this.call(path, { reservationId, lockTokens }, [alreadyDone]);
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
  if (item.type === 'ticket') return [{ itemType: 'ticket', itemId: item.itemId, date: item.visitDate, quantity: item.quantity }];
  if (item.type === 'accommodation') {
    return eachNight(item.checkInDate, item.checkOutDate).map((date) => ({ itemType: 'accommodation', itemId: item.itemId, date, quantity: item.quantity }));
  }
  if (item.priceUnit === 'per_hour') throw new BadRequestException('Squad 5 mengunci berdasarkan tanggal dan belum dapat merepresentasikan sewa per jam');
  const duration = item.priceUnit === 'per_day' ? item.duration : 1;
  return Array.from({ length: duration }, (_, offset) => ({ itemType: 'transport', itemId: item.itemId, date: addDays(item.startDate, offset), quantity: item.quantity }));
}

function eachNight(checkIn: string, checkOut: string) {
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
  if (nights > 365) throw new BadRequestException('Maksimal masa inap adalah 365 malam');
  return Array.from({ length: nights }, (_, offset) => addDays(checkIn, offset));
}

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
