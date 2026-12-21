# InventoryValidationPort contract

Checkout mirrors `production-api/src/inventory/inventory.types.ts` locally so this package remains independently buildable. The sibling implementation remains the source contract.

```ts
validateAndReserve(tx: PoolClient, items: readonly CheckoutItem[]): Promise<InventoryValidationResult>;

interface InventoryValidationResult {
  status: 'validated_and_locked';
  items: InventoryDay[];
}

interface InventoryDay {
  item_type: 'ticket' | 'accommodation' | 'transport';
  item_reference_id: string;
  visit_date: string;
  quantity: number;
  rental_scheme?: 'with_driver' | 'self_drive' | 'per_route';
}
```

The request union is exact and snake_case:

- Ticket: `item_type`, `ticket_id`, `visit_date`, `quantity`.
- Accommodation: `item_type`, `room_id`, `check_in`, `check_out`, `quantity`.
- Transport: `item_type`, `transport_id`, `rental_scheme`, `price_unit: 'per_day'`, `start_date`, `end_date`, `quantity`.

Requirements:

- `tx` is the exact `PoolClient` opened and owned by CheckoutService, with its transaction already active.
- Use `tx` for all inventory queries. Do not acquire another connection and do not issue `BEGIN`, `COMMIT`, or `ROLLBACK`.
- Throw the validator's structured `InventoryError` for invalid or unavailable inventory; do not return partial success.
- The result must be `status: 'validated_and_locked'` with the complete normalized `InventoryDay[]`.
- CheckoutService independently expands the request ranges, aggregates overlapping/same-day demand, and checks every returned row. It rejects missing, duplicate, unexpected, malformed, wrong-quantity, wrong-resource, or wrong-rental-scheme lines before persisting them.
- CheckoutService persists each normalized daily line, including the full snake_case row in `booking_items.checkout_details`.

Do not return a `success` property or the original checkout items in place of normalized daily rows. Do not calculate client-trusted prices or make a payment request.
