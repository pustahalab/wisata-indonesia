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
4. Call Squad 5 lock API before beginning the database transaction.
5. Begin one `SERIALIZABLE` transaction, call the inventory port with that same `PoolClient`, check normalized daily lines, insert booking and all daily booking items, then commit.
6. Retry the whole transaction up to three total attempts for SQLSTATE `40001` and `40P01`, with exponential jitter. Reuse the same external lock and check expiry before every attempt; rollback must succeed before retry.
7. On known DB failure rollback and compensate via Squad 5 release. Failed release is logged without tokens and queued encrypted for retry.
8. Release the session advisory lock on the same connection in `finally`; destroy the connection if rollback or unlock fails.

The session advisory lock serializes concurrent same-key requests without holding a PostgreSQL transaction over an HTTP call. PostgreSQL and Redis are separate systems; compensation and the retry queue do not form a distributed atomic commit. A non-retryable COMMIT error triggers a user/key lookup: a matching fingerprint returns the stored checkout, an unavailable lookup returns 503 and retains the hold, and a confirmed missing row triggers compensation.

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

The host must also have its `PG_POOL` provider and authentication middleware. The dynamic module provides `LockTokenCrypto` and the default HTTP `INVENTORY_LOCK` adapter; a host may override the latter with a provider bound to `INVENTORY_LOCK`. Configure `INVENTORY_LOCK_API_URL` and `CHECKOUT_LOCK_TOKEN_KEY` (base64 for exactly 32 bytes). Checkout declares Nest common and pg as peer dependencies so the host supplies a single Nest runtime and its existing PostgreSQL client.

Integration steps once the missing sibling module is supplied:

1. Add an `InventoryModule` that provides and exports `TicketInventoryRepository`, `AccommodationInventoryRepository`, `TransportInventoryRepository`, and `InventoryValidationService`. Bind `VERIFIED_DAILY_TRANSPORT_STOCK` only after the unit source is verified.
2. In the actual Nest host, keep the existing `PG_POOL` provider and import `CheckoutModule.register({ imports: [InventoryModule], inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService } })`.
3. Ensure the host authentication layer populates `req.user.id`; configure `INVENTORY_LOCK_API_URL` and `CHECKOUT_LOCK_TOKEN_KEY`.
4. Run the combined PostgreSQL test against a disposable canonical schema with a real active weekday ticket fixture. It instantiates the sibling's real `InventoryValidationService` and repositories directly and checks success, replay, and rollback on a missing ticket. Do not enable transport until daily fleet stock is verified.

The host at `Squad-2/Sprint-4/production-api` has no authentication guard/middleware that populates `req.user.id`; its README delegates JWT authentication to a shared gateway. The sibling inventory package exports the service and repositories but has no `InventoryModule`. Wiring into the real host is blocked until both are supplied. Adding the route now would either fail dependency resolution or expose it without verified identity; no body `user_id` bypass is provided.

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

Run `npm run typecheck`, `npm run build`, and `npm test` from this folder. Unit tests fake PostgreSQL and the validator; adapter tests fake HTTP. For integration, apply the up migration to a disposable canonical schema and set `DATABASE_URL`, `CHECKOUT_TEST_USER_ID`, `CHECKOUT_TEST_TICKET_ID`, and a base64 32-byte `CHECKOUT_LOCK_TOKEN_KEY`. Optional `CHECKOUT_TEST_VISIT_DATE` must match the ticket's weekday/weekend type. Run `npm run test:integration`; it builds the sibling inventory package before using its real validator and repositories. The integration test skips only if `DATABASE_URL` is absent; once set, missing fixture variables or schema errors fail the test. Never point it at a shared or production database. No lint script is configured.
