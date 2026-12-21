-- Draft only: requires team review and application to the shared PostgreSQL schema.
ALTER TABLE bookings ADD COLUMN idempotency_key VARCHAR(128);
CREATE UNIQUE INDEX bookings_user_idempotency_key_uq
    ON bookings (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
ALTER TABLE booking_items ADD COLUMN checkout_details JSONB;
