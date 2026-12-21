# InventoryValidationPort contract

Provider token: `INVENTORY_VALIDATION`.

```ts
validateAndReserve(tx: PoolClient, items: CheckoutItem[]): Promise<{
  success: true;
  items: CheckoutItem[];
}>;
```

- `tx` is the exact `PoolClient` opened and owned by CheckoutService.
- Use `tx` for all inventory reads, locks, and writes. Do not obtain another connection.
- Do not execute `BEGIN`, `COMMIT`, or `ROLLBACK`.
- Throw a structured Nest `HttpException` for an unavailable item (normally 409) or dependency failure (5xx). Never return partial success.
- On success, return the complete validated cart unchanged in meaning. Item order may differ, but type, item ID, quantity, ticket visit date, accommodation check-in/check-out dates, transport start date, duration, and price unit must match. CheckoutService verifies this before inserting booking data.
- Do not calculate a client-trusted price or make a payment request.

The checkout service currently accepts at most 20 input lines, quantity 1–500, and duration 1–365. It stores the normalized item shape in `booking_items.checkout_details` for later inventory lifecycle and partner integration.
