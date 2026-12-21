import type { PoolClient } from 'pg';

export type CheckoutItem =
  | { type: 'ticket'; itemId: string; quantity: number; visitDate: string }
  | { type: 'accommodation'; itemId: string; quantity: number; checkInDate: string; checkOutDate: string }
  | { type: 'transport'; itemId: string; quantity: number; startDate: string; duration: number; priceUnit: 'per_hour' | 'per_day' | 'per_trip' };

export interface InventoryValidationPort {
  /** Return the exact validated cart (order may differ); throw if any line is unavailable. */
  validateAndReserve(tx: PoolClient, items: CheckoutItem[]): Promise<{ success: true; items: CheckoutItem[] }>;
}

export interface InventoryLockResult {
  reservationId: string;
  lockTokens: Array<{ key: string; lockToken: string }>;
  expiresAt: string;
}

export interface InventoryLockPort {
  acquire(userId: string, items: CheckoutItem[]): Promise<InventoryLockResult>;
  release(reservationId: string, lockTokens: InventoryLockResult['lockTokens']): Promise<void>;
  confirm(reservationId: string, lockTokens: InventoryLockResult['lockTokens']): Promise<void>;
}

export const PG_POOL = 'PG_POOL';
export const INVENTORY_VALIDATION = 'INVENTORY_VALIDATION';
export const INVENTORY_LOCK = 'INVENTORY_LOCK';
