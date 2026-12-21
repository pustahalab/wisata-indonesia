# Sprint 6 Squad 2 — Multi partner checkout

Checkout accepts snake_case ticket, accommodation, and transport items. It validates the entire basket with the real `InventoryValidationService` before inserting one unpaid booking and its normalized daily `booking_items`. Amounts are provisional zero values and `payment_ready` remains false.

## Transaction and locking

The checkout service owns one PostgreSQL `PoolClient` and one `SERIALIZABLE` transaction for all inventory checks and writes. The inventory service receives that client, acquires catalog and daily stock rows in deterministic order, reads active booking usage after locks, and never begins, commits, rolls back, or releases the client. Any invalid item rejects the complete basket. Checkout then rolls back all writes.

Before opening the transaction, checkout takes a session advisory lock for the authenticated user and idempotency key. The fingerprint is SHA-256 over normalized daily lines, so semantically identical requests replay the same booking even when item order differs. A changed payload returns HTTP 409. Concurrent inserts are also protected by the unique `(user_id, idempotency_key)` index in the migration.

Serialization failures (`40001`) and deadlocks (`40P01`) retry the complete transaction up to three times with bounded jitter. The external inventory hold is reused and its expiry is checked before each attempt and again immediately before commit. Failed rollback destroys the connection. An uncertain commit is checked using a fresh connection; a matching row is returned, a confirmed missing row is compensated, and an unavailable or indeterminate result returns 503 while preserving the hold.

## Release lifecycle

Confirm requires a paid booking. Release locks the booking row with `FOR UPDATE` and accepts an unpaid, cancelled, or expired unpaid booking only while its reservation is locked. The external release must succeed before the database marks the booking cancelled/released. A failed database write after external release is reconciled using a fresh connection; if the database outcome is still uncertain, the connection is destroyed and the operation returns 503 so the same checkout ID can be retried. The external confirm/release operation must be idempotent. Cancelled and expired unpaid bookings no longer count as inventory use. `retryPendingCompensations()` is the host worker hook for failed checkout compensation.

## Nest integration

Use the host's existing PostgreSQL pool provider (`PG_POOL`) and the inventory package's exported module. Import both packages into one host Nest application and bind the checkout validation token to the existing service:

```ts
import { InventoryModule, InventoryValidationService } from 'nusantarago-squad2-inventory';
import { CheckoutModule, INVENTORY_VALIDATION } from 'nusantarago-multi-partner-checkout';

const inventory = InventoryModule.register({ imports: [DatabaseModule] });
const checkout = CheckoutModule.register({
  imports: [DatabaseModule, inventory],
  inventoryValidation: { provide: INVENTORY_VALIDATION, useExisting: InventoryValidationService },
});
```

The host must provide a verified authenticated principal as `req.user.id`, the existing `PG_POOL`, `INVENTORY_LOCK_API_URL`, and a base64 32-byte `CHECKOUT_LOCK_TOKEN_KEY`. Checkout has no trusted identity source in its request body and does not create another Nest or PostgreSQL runtime. The Sprint 4 host currently delegates authentication to an external gateway and does not include a checkout controller/module, so endpoint wiring remains blocked until that host integration point supplies the authenticated principal. The package service and combined database test are usable independently.

## Migrations

Review and apply `migrations/001_checkout_idempotency_and_details.sql` to the canonical booking schema before enabling checkout. The migration adds the idempotency fingerprint, lifecycle fields, daily checkout details, and compensation queue. The transport daily stock migration belongs to the sibling inventory package and must also be applied to the same schema. Do not seed positive transport units without owner verified physical fleet data.

## Verification

From this directory:

```powershell
npm ci
npm run typecheck
npm run build
npm test
```

The combined PostgreSQL integration suite uses `CheckoutService`, `InventoryValidationService`, and all three real PostgreSQL repositories. It checks mixed ticket/room/transport checkout, idempotency replay and conflict, missing stock rollback, partial detail-write rollback, expiry before commit, concurrent oversell, active and expired usage, and release retry. It creates a uniquely named temporary schema, applies both migrations, and drops that schema afterward. Supply only a disposable test database URL:

```powershell
$env:CHECKOUT_TEST_DATABASE_URL = 'postgres://.../disposable_test_db'
npm run test:integration
```

The test never reads `DATABASE_URL`. If `CHECKOUT_TEST_DATABASE_URL` is absent, the PostgreSQL integration cases are skipped and must be reported as BLOCKED, not passed. The inventory package's separate PostgreSQL suite uses `INVENTORY_TEST_DATABASE_URL`:

```powershell
Set-Location ../production-api
$env:INVENTORY_TEST_DATABASE_URL = 'postgres://.../disposable_test_db'
npm run test:integration
```

Neither suite should use production or shared application data. The checkout integration test uses a fake external lock port to isolate the PostgreSQL atomicity boundary; it does not prove Redis or Squad 5 availability.
