import type { PoolClient } from 'pg';

export type CheckoutItem =
  | { type: 'ticket'; itemId: string; quantity: number; visitDate: string }
  | { type: 'accommodation'; itemId: string; quantity: number; checkInDate: string; checkOutDate: string }
  | { type: 'transport'; itemId: string; quantity: number; startDate: string; duration: number; priceUnit: 'per_hour' | 'per_day' | 'per_trip' };

export interface InventoryValidationPort {
  /** Must use tx and throw on any unavailable item; never owns transaction lifecycle. */
  validateAndReserve(tx: PoolClient, items: CheckoutItem[]): Promise<{ success: true; items: CheckoutItem[] }>;
}

export interface InventoryLockPort {
  acquire(userId: string, items: CheckoutItem[]): Promise<{ reservationId: string; lockTokens: Array<{ key: string; lockToken: string }>; expiresAt: string }>;
  release(reservationId: string, lockTokens: Array<{ key: string; lockToken: string }>): Promise<void>;
  confirm(reservationId: string, lockTokens: Array<{ key: string; lockToken: string }>): Promise<void>;
}

export const INVENTORY_VALIDATION = 'INVENTORY_VALIDATION';
export const INVENTORY_LOCK = 'INVENTORY_LOCK';
