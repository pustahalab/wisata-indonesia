# Sprint 6 Squad 2 — Multi-partner checkout orchestration

NestJS module for creating one unpaid checkout after all submitted inventory has been validated in the caller-owned PostgreSQL transaction. It does not initiate payment.

## Flow

```mermaid
sequenceDiagram
  participant API as Authenticated API
  participant C as CheckoutService
  participant L as InventoryLockPort
  participant DB as PostgreSQL
  participant V as InventoryValidationPort
  API->>C: POST reserve + authenticated user ID
  C->>DB: Check idempotency key
  C->>L: Acquire locks for complete cart
  C->>DB: BEGIN + idempotency advisory lock
  C->>V: validateAndReserve(tx, normalized items)
  V->>DB: Inventory queries using same tx
  C->>DB: Insert unpaid booking and booking_items
  C->>DB: COMMIT
  C-->>API: checkout ID + expiry
  Note over C,L: Any failure after lock acquisition rolls back DB and releases every lock.
```

## Files and setup

- `src/checkout`: DTO validation, controller and orchestration service.
- `src/contracts/checkout.types.ts`: shared item shape and dependency ports.
- `migrations/001_checkout_idempotency_and_details.sql`: draft only; add the idempotency key and retain exact stay/rental fields on booking items.
- `test/checkout.service.test.js`: mocked database and adapter tests, not a live database integration test.

Run `npm install`, `npm run typecheck`, `npm run build`, and `npm test` from this directory. The host Nest app must import `CheckoutModule`, expose the existing `PG_POOL` provider, bind `INVENTORY_VALIDATION` and `INVENTORY_LOCK`, and install authentication middleware that sets `req.user.id`.

## API

`POST /api/v1/checkouts/reserve` requires an authenticated user and accepts:

```json
{
  "idempotency_key": "checkout-unique-001",
  "items": [
    { "type": "ticket", "itemId": "123e4567-e89b-42d3-a456-426614174000", "quantity": 3, "visitDate": "2027-02-10" },
    { "type": "accommodation", "itemId": "123e4567-e89b-42d3-a456-426614174001", "quantity": 2, "checkInDate": "2027-02-10", "checkOutDate": "2027-02-12" },
    { "type": "transport", "itemId": "123e4567-e89b-42d3-a456-426614174002", "quantity": 1, "startDate": "2027-02-10", "duration": 2, "priceUnit": "per_day" }
  ]
}
```

Success returns `checkout_id`, `booking_code`, `status: unpaid`, `expires_at`, `reservation_id`, validated items, and `payment_ready: false`. The current schema has no agreed price quote contract, so this module records zero-valued provisional line amounts and explicitly does not create a payment request. Pricing must be agreed before this checkout can be sent to payment.

Invalid requests return 400, missing auth returns 401, lock/inventory conflicts should map to 409 in the adapters, and infrastructure failures return 5xx. A DB transaction failure attempts rollback and then releases all acquired locks. Successful reservations keep their lock until the payment lifecycle calls the adapter's `confirm` or `release` method.

## Contracts and dependencies

`InventoryValidationPort.validateAndReserve(tx, items)` receives the same `PoolClient` that CheckoutService owns. Its implementation must not connect, begin, commit or rollback; it must throw a structured Nest exception/error if any line is unavailable. No partial success may be returned.

`InventoryLockPort.acquire` must atomically lock the normalized cart and return the Squad 5 `reservationId`, all `{key, lockToken}` pairs and expiry. `release` compensates database failures. `confirm` is reserved for the payment success lifecycle; this module does not call it during checkout creation.

Squad 5's current Express service uses in-memory mock inventory/fallback and expects `userId`, `itemType`, `itemId`, `date`, `quantity`. Its item date model does not represent accommodation checkout dates or hourly transport durations. An adapter must expand dates consistently and must not be described as production-ready until Redis and inventory backing are verified.

## Schema and squad coordination

The shared blueprint already defines `bookings` and `booking_items`, but neither stores an idempotency key nor the accommodation/rental interval. The included migration is a review draft and has not been applied. CheckoutService depends on those two added columns.

Mobile Sprint 6 currently has `createBooking` marked as a mock with no endpoint. It often carries destination/accommodation IDs rather than the inventory row IDs required here (`destination_tickets`, `accommodation_rooms.room_id`, `transport_services.transport_id`). Coordinate ID resolution and dates with Squad 1/4; this API does not guess or remap IDs. The provided Squad 4 SQL uses `room_id` and `transport_id`, while the older blueprint schema differs, so the deployed database must be confirmed.

No JWT guard exists in the inspected Sprint 4 API. The controller requires `req.user.id` from the host authentication layer and never accepts `user_id` from the request body. The InventoryValidationPort implementation and production lock adapter are still pending from the other owners.
