import { HttpException } from '@nestjs/common';

export type RentalScheme = 'with_driver' | 'self_drive' | 'per_route';

export type InventoryItem =
  | { item_type: 'ticket'; ticket_id: string; visit_date: string; quantity: number }
  | { item_type: 'accommodation'; room_id: string; check_in: string; check_out: string; quantity: number }
  | {
      item_type: 'transport';
      transport_id: string;
      rental_scheme: RentalScheme;
      price_unit: 'per_day';
      start_date: string;
      end_date: string;
      quantity: number;
    };

export interface InventoryDay {
  item_type: InventoryItem['item_type'];
  item_reference_id: string;
  visit_date: string;
  quantity: number;
  rental_scheme?: RentalScheme;
}

export interface InventoryValidationResult {
  status: 'validated_and_locked';
  items: InventoryDay[];
}

export interface TransportDailyStock {
  transport_id: string;
  service_date: string;
  total_units: number;
  is_active: boolean;
  updated_by_user_id: string;
  updated_at: Date;
}

const statusByCode = {
  INVENTORY_TRANSACTION_REQUIRED: 500,
  INVALID_INVENTORY_ITEM: 400,
  TRANSPORT_STOCK_FORBIDDEN: 403,
  TRANSPORT_STOCK_IN_USE: 409,
  INVENTORY_NOT_FOUND: 404,
  INVENTORY_INACTIVE: 409,
  TICKET_DAY_MISMATCH: 409,
  RENTAL_SCHEME_MISMATCH: 409,
  INSUFFICIENT_INVENTORY: 409,
  INVENTORY_DATA_UNAVAILABLE: 503,
  TRANSPORT_STOCK_UNAVAILABLE: 503,
} as const;

export class InventoryError extends HttpException {
  constructor(
    readonly code: keyof typeof statusByCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super({ code, message, details }, statusByCode[code]);
  }
}
