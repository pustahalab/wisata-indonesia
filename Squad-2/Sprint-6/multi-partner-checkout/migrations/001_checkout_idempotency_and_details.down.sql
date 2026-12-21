-- Destructive to newly stored checkout lifecycle data. Export/retain that data before rollback.
DROP TABLE IF EXISTS checkout_lock_compensations;
DROP INDEX IF EXISTS bookings_inventory_reservation_id_uq;
DROP INDEX IF EXISTS bookings_user_idempotency_key_uq;
ALTER TABLE booking_items DROP COLUMN IF EXISTS checkout_details;
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_inventory_reservation_status_check;
ALTER TABLE bookings
    DROP COLUMN IF EXISTS inventory_lock_tokens_encrypted,
    DROP COLUMN IF EXISTS inventory_expires_at,
    DROP COLUMN IF EXISTS inventory_reservation_status,
    DROP COLUMN IF EXISTS inventory_reservation_id,
    DROP COLUMN IF EXISTS request_fingerprint,
    DROP COLUMN IF EXISTS idempotency_key;
