import type { PoolClient } from 'pg';

export type RentalScheme = 'with_driver' | 'self_drive' | 'per_route';

// Mirrors production-api/src/inventory/inventory.types.ts; kept local so this package builds independently.
export type CheckoutItem =
  | { item_type: 'ticket'; ticket_id: string; visit_date: string; quantity: number }
  | { item_type: 'accommodation'; room_id: string; check_in: string; check_out: string; quantity: number }
  | { item_type: 'transport'; transport_id: string; rental_scheme: RentalScheme; price_unit: 'per_day'; start_date: string; end_date: string; quantity: number };

export interface InventoryDay {
  item_type: CheckoutItem['item_type'];
  item_reference_id: string;
  visit_date: string;
  quantity: number;
  rental_scheme?: RentalScheme;
}

export interface InventoryValidationResult {
  status: 'validated_and_locked';
  items: InventoryDay[];
}

export interface InventoryValidationPort {
  validateAndReserve(tx: PoolClient, items: readonly CheckoutItem[]): Promise<InventoryValidationResult>;
}

export interface InventoryLockResult {
  reservation_id: string;
  lock_tokens: Array<{ key: string; lock_token: string }>;
  expires_at: string;
}

export interface InventoryLockPort {
  acquire(user_id: string, items: readonly CheckoutItem[]): Promise<InventoryLockResult>;
  release(reservation_id: string, lock_tokens: InventoryLockResult['lock_tokens']): Promise<void>;
  confirm(reservation_id: string, lock_tokens: InventoryLockResult['lock_tokens']): Promise<void>;
}

export const PG_POOL = 'PG_POOL';
export const INVENTORY_VALIDATION = 'INVENTORY_VALIDATION';
export const INVENTORY_LOCK = 'INVENTORY_LOCK';
