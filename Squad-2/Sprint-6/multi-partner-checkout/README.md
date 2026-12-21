# Sprint 6 Squad 2 — Multi-partner checkout orchestration

NestJS module that reserves one unpaid checkout after every inventory line has been validated using the same PostgreSQL transaction. It does not create a payment request. `total_amount`, item prices, and subtotals remain zero until a trusted pricing contract is available; `payment_ready` is always `false`.

## Orchestration and transaction ownership

```mermaid
sequenceDiagram
  participant API as Authenticated API
  participant C as CheckoutService
  participant DB as PostgreSQL
  participant L as Squad 5 lock API
  participant V as InventoryValidationPort
  API->>C: user ID from req.user + checkout request
  C->>DB: Connect and acquire session advisory lock (user,key)
  C->>DB: Read existing key and compare request fingerprint
  opt key is new
    C->>L: Acquire all locks (no PostgreSQL transaction open)
    C->>DB: BEGIN
    C->>V: validateAndReserve(same PoolClient, exact items)
    C->>DB: Insert booking and every booking_item
    C->>DB: COMMIT
  end
  C->>DB: Release session advisory lock on same connection
  C-->>API: persisted response, without lock tokens
```

CheckoutService owns `BEGIN`, `COMMIT`, and `ROLLBACK`. A session advisory lock serializes identical user/key requests before any Redis call, so a concurrent retry reads the first result without acquiring another inventory lock. It is not a transaction-level advisory lock, and no transaction is open during the Squad 5 HTTP request. A SHA-256 fingerprint rejects reuse of a key for different normalized items; the partial unique index is the final database guard.

If PostgreSQL fails after Squad 5 grants a lock, CheckoutService tries `release`. A failed release is logged without tokens and queued with encrypted tokens in `checkout_lock_compensations`; `retryPendingCompensations()` can retry with capped exponential delay. Redis and PostgreSQL do not share an atomic transaction. If PostgreSQL cannot record the compensation either, the structured error log is the remaining reconciliation signal and the lock expires by TTL.

## Dependency injection

The existing Sprint 4 `InfrastructureModule` exports the string token `PG_POOL`; this module injects that exact token and does not make a second pool. The production `AppModule` does not yet import CheckoutModule, so integration remains an explicit host change after the validator implementation is available.

Register with a concrete inventory validator:

```ts
CheckoutModule.register({
  imports: [InventoryModule],
  inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService },
  // Optional replacement for the included HTTP adapter:
  // inventoryLock: { provide: INVENTORY_LOCK, useExisting: InventoryLockAdapter },
})
```

The default lock provider is `InventoryLockAdapter`, configured with `INVENTORY_LOCK_API_URL` (for example `http://localhost:3003`). `CHECKOUT_LOCK_TOKEN_KEY` is required and must be a base64 encoded 32-byte AES key. Tokens are encrypted with AES-256-GCM before database storage and never returned to Flutter or written to logs. Missing configuration fails closed.

## Validator contract

`InventoryValidationPort.validateAndReserve(tx, items)` receives CheckoutService's `PoolClient`. It must use that client for all inventory reads/updates, must not connect or issue transaction control statements, and must throw on any unavailable line. A success response must contain the exact validated cart items (order may differ); CheckoutService checks item type, ID, date/range, quantity, duration, and unit before writing anything. See [INVENTORY_VALIDATION_CONTRACT.md](./INVENTORY_VALIDATION_CONTRACT.md).

## API and response

`POST /api/v1/checkouts/reserve` requires host authentication middleware to set `req.user.id`. Client-supplied `user_id` is rejected. See [openapi.yaml](./openapi.yaml) for the request schema. Success response fields are stable for first and repeated calls: `checkout_id`, `booking_code`, `status`, `expires_at`, `reservation_id`, `reservation_status`, `items`, `idempotent`, and `payment_ready`. The retry changes only `idempotent` to `true`. Lock tokens are private.

Bad DTOs return 400; missing authentication returns 401; inventory/lock conflicts return 409; dependency and database failures return 503. SQL details and Squad 5 response messages are not passed to clients.

## Reservation lifecycle

The encrypted Squad 5 tokens and reservation ID are persisted with the booking. Internal service operations `confirmInventoryReservation(checkoutId)` and `releaseInventoryReservation(checkoutId)` serialize by checkout advisory lock, check expiry, call Squad 5 without an open DB transaction, then update the inventory reservation state. They are intended for a later trusted payment lifecycle; no payment or lifecycle HTTP endpoint is added here. `retryPendingCompensations()` is the retry hook for a host worker.

Squad 5's implementation stores reservation records in process memory. Its Redis keys may outlive a process restart, but `confirm`/`release` look up the reservation in that memory map; after restart the durable booking token record may no longer be actionable through its API. The current API also mutates mock inventory and can fall back to in-memory locks. Durable lifecycle and production readiness therefore remain blocked until Squad 5 supplies a persistent reservation registry and production-backed locking. The adapter is contract-tested against the repository's route/payload code, not against a running production Redis service.

The adapter maps tickets to their visit date, accommodation to one lock line per night from check-in inclusive to check-out exclusive, and daily transport to one line per rental day. A per-trip transport locks its start date once. Hourly transport is rejected because the Squad 5 API has no time/range field; no hour-level behavior is guessed. The room and transport IDs must already be inventory IDs (`room_id`, `transport_id` in the Squad 4 SQL), and ticket IDs must be `destination_tickets` IDs. Mobile currently has no checkout endpoint and may send parent destination/accommodation IDs; that mapping is a Squad 1/4 integration dependency.

## Schema migration

`migrations/001_checkout_idempotency_and_details.sql` is a draft for the PostgreSQL schema documented by the production API (`bookings`, `booking_items`). It uses additive `IF NOT EXISTS` changes for request fingerprint, idempotency, reservation lifecycle/encrypted tokens, exact item JSON details, and a compensation retry table. It has not been applied. Review it against the actual shared database before applying. The `.down.sql` removes these columns and compensation records, so retain/export lifecycle data before rollback. No shared or production database was changed.

No official pricing source exists in the inspected production API/schema, and the older Squad 4 and blueprint room/transport schema shapes differ. This module stores the exact request details and provisional zero price only; it must not be wired to payment until schema and trusted pricing decisions are made.

## Tests

From this directory run `npm install`, `npm run typecheck`, `npm run build`, and `npm test`. Unit tests use fake PostgreSQL and lock/validator providers. The PostgreSQL integration test requires `DATABASE_URL`, `CHECKOUT_TEST_USER_ID`, and `CHECKOUT_LOCK_TOKEN_KEY`, plus the reviewed migration applied to a disposable test database. It is skipped without all three variables. Adapter tests use a fake `fetch`; they do not prove Squad 5 production availability. No lint script is configured.
