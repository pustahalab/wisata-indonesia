-- Tabel paket untuk database uji #36 (bukan untuk database tim)
-- DDL Squad 3 tidak bisa dijalankan bareng tabel Squad 4 karena package_items-nya
-- merujuk accommodation_rooms(id), sedangkan Squad 4 pakai room_id.
-- Jadi di sini cuma dibuat kolom yang dipakai endpoint pencarian (sprint-4).

CREATE TABLE IF NOT EXISTS tour_packages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    title varchar(250) NOT NULL,
    package_type varchar(30) NOT NULL DEFAULT 'open_trip',
    duration_days int NOT NULL DEFAULT 1,
    min_pax int NOT NULL DEFAULT 1,
    max_pax int NOT NULL DEFAULT 20,
    base_price numeric(12,2) NOT NULL DEFAULT 0,
    itinerary_details jsonb NOT NULL DEFAULT '[]'::jsonb,
    cancellation_policy text
);

CREATE TABLE IF NOT EXISTS package_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id uuid NOT NULL REFERENCES tour_packages(id) ON DELETE CASCADE,
    item_type varchar(20) NOT NULL,
    destination_id uuid REFERENCES destinations(id) ON DELETE SET NULL,
    day_number smallint NOT NULL DEFAULT 1,
    sort_order smallint NOT NULL DEFAULT 1,
    notes text
);

-- indeks sama seperti di DDL Squad 3
CREATE INDEX IF NOT EXISTS idx_package_items_package ON package_items(package_id);
CREATE INDEX IF NOT EXISTS idx_package_items_destination ON package_items(destination_id)
    WHERE destination_id IS NOT NULL;
