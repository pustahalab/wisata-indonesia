# Sprint 6 Squad 2 — Multi-partner checkout orchestration

Checkout accepts the snake_case `InventoryItem` contract used by the sibling `production-api/src/inventory/` implementation. It stores an unpaid booking only after validation returns all normalized daily `InventoryDay` lines. Prices remain provisional zero values and every response has `payment_ready: false`; no payment request is made.

## Request contract

`POST /api/v1/checkouts/reserve` requires host authentication to populate `req.user.id`. `user_id` in the request body is rejected. The only root fields are `idempotency_key` and `items`.

```json
{
  "idempotency_key": "checkout-unique-001",
  "items": [
    { "item_type": "ticket", "ticket_id": "aaaaaaaa-1111-4111-8111-111111111111", "visit_date": "2099-06-01", "quantity": 3 },
    { "item_type": "accommodation", "room_id": "bbbbbbbb-2222-4222-8222-222222222222", "check_in": "2099-06-01", "check_out": "2099-06-03", "quantity": 2 },
    { "item_type": "transport", "transport_id": "cccccccc-3333-4333-8333-333333333333", "rental_scheme": "with_driver", "price_unit": "per_day", "start_date": "2099-06-01", "end_date": "2099-06-03", "quantity": 1 }
  ]
}
```

Dates use `YYYY-MM-DD`, Jakarta's current date boundary, and half-open periods: check-in/start inclusive and check-out/end exclusive. Quantity is 1–500, item count 1–20, and each range at most 365 days. Ticket, room, and transport IDs must be inventory row UUIDs. Transport accepts only `per_day` and rental schemes `with_driver`, `self_drive`, or `per_route`.

## Result and database writes

`InventoryValidationPort` mirrors the sibling service's return contract exactly:

```ts
{ status: 'validated_and_locked', items: InventoryDay[] }
```

Checkout independently expands the input to expected daily demand and aggregates overlapping/same-day rows. It rejects wrong status, missing/extra/duplicate/malformed lines, resource/type/date/quantity mismatches, and incorrect transport `rental_scheme`. Every accepted normalized daily row is written to `booking_items` with `item_type`, `item_reference_id`, `visit_date`, `quantity`, provisional zero price fields, and the complete snake_case row in `checkout_details`.

## Orchestration

1. Validate and canonicalize snake_case DTO fields.
2. Connect to PostgreSQL and acquire a session-level advisory lock for the authenticated user and idempotency key.
3. Load an existing checkout and compare its SHA-256 request fingerprint. Same key/same semantic items returns the stored checkout; same key/different items returns 409.
4. Call Squad 5 lock API before `BEGIN`.
5. Begin one transaction, call the inventory port with that same `PoolClient`, check normalized daily lines, insert booking and all daily booking items, then commit.
6. On DB failure rollback and compensate via Squad 5 release. Failed release is logged without tokens and queued encrypted for retry.
7. Release the session advisory lock on the same connection in `finally`.

The session advisory lock serializes concurrent same-key requests without holding a PostgreSQL transaction over an HTTP call. PostgreSQL and Redis are separate systems; compensation and the retry queue do not form a distributed atomic commit. Commit outcomes that remain ambiguous return 503 and retain the hold so a retry with the same key can reconcile it safely.

The stable response fields are `checkout_id`, `booking_code`, `status`, `expires_at`, `reservation_id`, `reservation_status`, normalized daily `items`, `idempotent`, and `payment_ready`. First and repeated responses differ only in `idempotent`. Lock tokens are not returned.

## Inventory lock adapter

The internal checkout and validator contracts are snake_case. `InventoryLockAdapter` deliberately translates to Squad 5's existing camelCase API: `userId`, `itemType`, `itemId`, `date`, `quantity`, `reservationId`, and `lockTokens`. It uses the current `/api/v1/inventory/lock`, `/confirm`, and `/release` routes and response envelope.

Accommodation maps to one Squad 5 date lock per night; per-day transport maps to one per rental date; per-trip is not accepted by checkout's current inventory contract. Squad 5 does not represent hours, so no per-hour conversion is made. Its current registry is in-memory and inventory may use mocks/memory fallback; adapter tests use fake HTTP responses and do not establish production Redis readiness.

## Lifecycle

Encrypted Squad 5 tokens and reservation IDs persist with the booking. `confirmInventoryReservation(checkout_id)` only confirms when the booking is `paid`; `releaseInventoryReservation(checkout_id)` is limited to `unpaid`, `cancelled`, or an unpaid booking whose hold expired. These are service operations for a future trusted payment lifecycle, not new HTTP endpoints. `retryPendingCompensations()` is the host worker hook.

Squad 5's confirm/release service looks up its reservation in a process-local map. After a Squad 5 process restart, a persisted checkout token may no longer be actionable even if Redis keys remain. This is a known lifecycle integration blocker until Squad 5 persists reservation metadata.

## Provider setup

`PG_POOL` is the same string token exported by the existing Squad 2 InfrastructureModule. `CheckoutModule.register()` requires a real provider bound to `INVENTORY_VALIDATION`; it does not create a fake validator. There is no `InventoryModule` in the sibling Sprint 6 production-api folder yet, so no real provider can currently be imported there. Once supplied, register its module/provider:

```ts
CheckoutModule.register({
  imports: [InventoryModule],
  inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService },
});
```

The host must also have its `PG_POOL` provider and authentication middleware. The dynamic module provides `LockTokenCrypto` and the default HTTP `INVENTORY_LOCK` adapter; a host may override the latter with a provider bound to `INVENTORY_LOCK`. Configure `INVENTORY_LOCK_API_URL` and `CHECKOUT_LOCK_TOKEN_KEY` (base64 for exactly 32 bytes). The existing AppModule is deliberately not changed before the actual inventory module is available.

Integration steps once the missing sibling module is supplied:

1. Add an `InventoryModule` that provides and exports `TicketInventoryRepository`, `AccommodationInventoryRepository`, `TransportInventoryRepository`, and `InventoryValidationService`. Bind `VERIFIED_DAILY_TRANSPORT_STOCK` only after the unit source is verified.
2. In the actual Nest host, keep the existing `PG_POOL` provider and import `CheckoutModule.register({ imports: [InventoryModule], inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService } })`.
3. Ensure the host authentication layer populates `req.user.id`; configure `INVENTORY_LOCK_API_URL` and `CHECKOUT_LOCK_TOKEN_KEY`.
4. Select and migrate a disposable PostgreSQL schema, then add a combined integration harness that instantiates the real validator; the current PostgreSQL test uses a contract-shaped fake because the sibling module is not present. Do not enable transport until daily fleet stock is verified.

## Schema and remaining integration blockers

The checkout migration is a draft for PostgreSQL's blueprint/Squad 3 booking schema and has not been applied. It adds idempotency fingerprint, reservation lifecycle/encrypted tokens, `checkout_details`, and compensation retry storage. The `.down.sql` removes those fields and queued compensation data; export lifecycle data before rollback.

The inventory implementation's assumptions do not match all repository schemas:

- Validator queries `accommodation_rooms.id` and `total_stock`; Squad 4's SQL has `room_id`, `total_rooms`, and `available_rooms`, with no dated stock calendar.
- Validator queries `transport_services.id`, `rental_scheme`, `available_units`, and `is_active`. Squad 4's SQL instead has `transport_id`, `without_driver`, `capacity`, and `price_unit`; capacity is passengers, not fleet units. Squad 3 adds `available_units`/`is_active`, but its default unit count still needs stock-owner verification.
- Squad 4's `without_driver` does not match validator's `self_drive`.
- No deployed schema was verified. A single database/catalog choice and a trusted source for room/transport daily stock must be agreed before enabling the validator.
- Flutter cart does not yet send the required inventory row IDs and its booking method is still a mock. Resolve IDs before this endpoint is called; checkout does not guess a parent-to-inventory mapping.
- No trusted pricing contract is available. Zero-valued provisional rows must never be sent to payment.

## Tests

Run `npm run typecheck`, `npm run build`, and `npm test` from this folder. Unit tests fake PostgreSQL and the validator; adapter tests fake HTTP. The PostgreSQL integration test needs `DATABASE_URL`, `CHECKOUT_TEST_USER_ID`, and `CHECKOUT_LOCK_TOKEN_KEY`, plus the draft migration applied to a disposable database. It does not yet load the sibling validator. No integration test is claimed unless that test runs. No lint script is configured.
