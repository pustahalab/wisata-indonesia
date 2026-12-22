-- Draft for review; apply only to the PostgreSQL schema used by production-api.
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS request_fingerprint CHAR(64),
    ADD COLUMN IF NOT EXISTS inventory_reservation_id VARCHAR(128),
    ADD COLUMN IF NOT EXISTS inventory_reservation_status VARCHAR(32) NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS inventory_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS inventory_lock_tokens_encrypted TEXT;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_inventory_reservation_status_check') THEN
        ALTER TABLE bookings ADD CONSTRAINT bookings_inventory_reservation_status_check
            CHECK (inventory_reservation_status IN ('none', 'locked', 'confirmed', 'released', 'expired'));
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_user_idempotency_key_uq
    ON bookings (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_inventory_reservation_id_uq
    ON bookings (inventory_reservation_id) WHERE inventory_reservation_id IS NOT NULL;

ALTER TABLE booking_items ADD COLUMN IF NOT EXISTS checkout_details JSONB;

CREATE TABLE IF NOT EXISTS checkout_lock_compensations (
    id BIGSERIAL PRIMARY KEY,
    reservation_id VARCHAR(128) NOT NULL UNIQUE,
    idempotency_key VARCHAR(128) NOT NULL,
    lock_tokens_encrypted TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_until TIMESTAMPTZ,
    last_error_code VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS checkout_lock_compensations_due_idx
    ON checkout_lock_compensations (next_attempt_at, id);
