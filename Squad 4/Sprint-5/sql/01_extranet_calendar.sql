-- =====================================================================
-- NUSANTARAGO - SPRINT 5
-- Extranet Penginapan Lokal (Kalender Kamar) & Marketplace Transportasi Lokal
--
-- Prasyarat : "akomodasi & transportasi.sql" (Sprint 1) sudah dijalankan
--             (tabel accommodations, accommodation_rooms, transport_services).
-- Sifat     : tambahan (additive) & idempoten. Tidak mengubah/menghapus kolom Sprint 1,
--             jadi query pencarian penginapan terdekat yang membaca tabel itu tetap berjalan.
-- Concurrency: semua fungsi tulis mengunci baris kalender (SELECT ... FOR UPDATE, urut tanggal)
--             sehingga kamar/unit terakhir tidak pernah terjual dua kali. Ini Tier 2 pada
--             dokumen arsitektur. Tier 1 (Redis Redlock 15 menit) berada di layanan Inventory Locking;
--             fungsi di sini yang memotong stok saat pembayaran dikonfirmasi dan mengembalikannya saat refund.
-- Pesan error : 'KODE: penjelasan' (KODE sama dengan kode error API Node).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Kolom tambahan pada tabel Sprint 1
-- ---------------------------------------------------------------------
ALTER TABLE accommodations
    ADD COLUMN IF NOT EXISTS owner_partner_id UUID,                      -- pemilik (partners.id, partner_type = accommodation)
    ADD COLUMN IF NOT EXISTS local_owned      BOOLEAN NOT NULL DEFAULT TRUE;  -- penanda homestay warga (filter 'hanya penginapan lokal')

ALTER TABLE transport_services
    ADD COLUMN IF NOT EXISTS owner_partner_id UUID,                      -- pemilik (partners.id, partner_type = transport)
    ADD COLUMN IF NOT EXISTS units_total      INTEGER NOT NULL DEFAULT 1, -- jumlah unit armada fisik
    ADD COLUMN IF NOT EXISTS route            VARCHAR(200);               -- wajib untuk rental_scheme = per_route

DO $$ BEGIN
    ALTER TABLE transport_services ADD CONSTRAINT chk_transport_units_total CHECK (units_total >= 1);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE transport_services ADD CONSTRAINT chk_transport_route_scheme
        CHECK (rental_scheme <> 'per_route' OR (route IS NOT NULL AND price_unit = 'per_trip'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE transport_services ADD CONSTRAINT chk_transport_vehicle_type
        CHECK (lower(vehicle_type) IN ('mobil','motor','bus','kapal','jip'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_accommodations_owner ON accommodations (owner_partner_id);
CREATE INDEX IF NOT EXISTS idx_transport_owner      ON transport_services (owner_partner_id);

-- ---------------------------------------------------------------------
-- 2. Kalender kamar: override per tanggal (baris hanya ada bila pernah diubah/dipesan)
--    total_rooms NULL = ikut accommodation_rooms.total_rooms; price NULL = ikut base_price
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS room_calendar (
    room_id       UUID    NOT NULL REFERENCES accommodation_rooms(room_id) ON DELETE CASCADE,
    calendar_date DATE    NOT NULL,
    total_rooms   INTEGER,
    booked_rooms  INTEGER NOT NULL DEFAULT 0,
    price         NUMERIC(12,2),
    is_closed     BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_id, calendar_date),
    CONSTRAINT chk_rc_total   CHECK (total_rooms IS NULL OR total_rooms >= 0),
    CONSTRAINT chk_rc_booked  CHECK (booked_rooms >= 0),
    CONSTRAINT chk_rc_oversell CHECK (total_rooms IS NULL OR booked_rooms <= total_rooms),
    CONSTRAINT chk_rc_price   CHECK (price IS NULL OR (price >= 0 AND price <> 'NaN'::numeric)),
    CONSTRAINT chk_rc_closed_empty CHECK (NOT is_closed OR booked_rooms = 0)
);

CREATE TABLE IF NOT EXISTS room_reservations (
    booking_ref VARCHAR(100) PRIMARY KEY,
    room_id     UUID NOT NULL REFERENCES accommodation_rooms(room_id),
    checkin     DATE NOT NULL,
    checkout    DATE NOT NULL,
    quantity    INTEGER NOT NULL CHECK (quantity >= 1),
    total_price NUMERIC(14,2) NOT NULL CHECK (total_price >= 0),
    status      VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (checkout > checkin)
);
CREATE INDEX IF NOT EXISTS idx_room_res_room ON room_reservations (room_id, checkin);

-- ---------------------------------------------------------------------
-- 3. Kalender armada transportasi
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transport_calendar (
    transport_id  UUID    NOT NULL REFERENCES transport_services(transport_id) ON DELETE CASCADE,
    calendar_date DATE    NOT NULL,
    units_total   INTEGER,
    booked_units  INTEGER NOT NULL DEFAULT 0,
    price         NUMERIC(12,2),
    is_closed     BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (transport_id, calendar_date),
    CONSTRAINT chk_tc_total   CHECK (units_total IS NULL OR units_total >= 0),
    CONSTRAINT chk_tc_booked  CHECK (booked_units >= 0),
    CONSTRAINT chk_tc_oversell CHECK (units_total IS NULL OR booked_units <= units_total),
    CONSTRAINT chk_tc_price   CHECK (price IS NULL OR (price >= 0 AND price <> 'NaN'::numeric)),
    CONSTRAINT chk_tc_closed_empty CHECK (NOT is_closed OR booked_units = 0)
);

CREATE TABLE IF NOT EXISTS transport_reservations (
    booking_ref  VARCHAR(100) PRIMARY KEY,
    transport_id UUID NOT NULL REFERENCES transport_services(transport_id),
    start_date   DATE NOT NULL,
    end_date     DATE NOT NULL,
    units        INTEGER NOT NULL CHECK (units >= 1),
    total_price  NUMERIC(14,2) NOT NULL CHECK (total_price >= 0),
    status       VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_tr_res_transport ON transport_reservations (transport_id, start_date);

-- ---------------------------------------------------------------------
-- 4. Fungsi baca kalender (menggabungkan default tipe kamar + override)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_room_calendar(p_room UUID, p_from DATE, p_to DATE)
RETURNS TABLE (calendar_date DATE, total_rooms INT, booked INT, available INT, price NUMERIC, is_closed BOOLEAN)
LANGUAGE sql STABLE AS $$
    SELECT d::date,
           COALESCE(c.total_rooms, r.total_rooms),
           COALESCE(c.booked_rooms, 0),
           CASE WHEN COALESCE(c.is_closed, FALSE) THEN 0
                ELSE GREATEST(0, COALESCE(c.total_rooms, r.total_rooms) - COALESCE(c.booked_rooms, 0)) END,
           COALESCE(c.price, r.base_price),
           COALESCE(c.is_closed, FALSE)
    FROM accommodation_rooms r
    CROSS JOIN generate_series(p_from, p_to, interval '1 day') d
    LEFT JOIN room_calendar c ON c.room_id = r.room_id AND c.calendar_date = d::date
    WHERE r.room_id = p_room
    ORDER BY 1;
$$;

CREATE OR REPLACE FUNCTION fn_transport_calendar(p_transport UUID, p_from DATE, p_to DATE)
RETURNS TABLE (calendar_date DATE, units_total INT, booked INT, available INT, price NUMERIC, is_closed BOOLEAN)
LANGUAGE sql STABLE AS $$
    SELECT d::date,
           COALESCE(c.units_total, t.units_total),
           COALESCE(c.booked_units, 0),
           CASE WHEN COALESCE(c.is_closed, FALSE) THEN 0
                ELSE GREATEST(0, COALESCE(c.units_total, t.units_total) - COALESCE(c.booked_units, 0)) END,
           COALESCE(c.price, t.base_price),
           COALESCE(c.is_closed, FALSE)
    FROM transport_services t
    CROSS JOIN generate_series(p_from, p_to, interval '1 day') d
    LEFT JOIN transport_calendar c ON c.transport_id = t.transport_id AND c.calendar_date = d::date
    WHERE t.transport_id = p_transport
    ORDER BY 1;
$$;

-- Kompatibilitas Sprint 1: accommodation_rooms.available_rooms = sisa kamar malam ini
CREATE OR REPLACE FUNCTION fn_refresh_available_rooms(p_room UUID) RETURNS VOID
LANGUAGE sql AS $$
    UPDATE accommodation_rooms r
       SET available_rooms = LEAST(r.total_rooms, (SELECT available FROM fn_room_calendar(p_room, CURRENT_DATE, CURRENT_DATE)))
     WHERE r.room_id = p_room;
$$;

-- ---------------------------------------------------------------------
-- 5. Extranet: atur kalender kamar untuk rentang tanggal (inklusif), atomik
--    p_patch jsonb, kunci yang ada akan diterapkan:
--      {"total_rooms": 2, "price": 450000 | null (kembali ke harga dasar), "closed": true}
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_set_room_calendar(p_owner UUID, p_room UUID, p_from DATE, p_to DATE, p_patch JSONB)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
    rm accommodation_rooms; acc accommodations;
    v_total INT; v_price NUMERIC; v_closed BOOLEAN; bad_row room_calendar; n INT;
BEGIN
    SELECT * INTO rm FROM accommodation_rooms WHERE room_id = p_room;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: kamar tidak ditemukan'; END IF;
    SELECT * INTO acc FROM accommodations WHERE accommodation_id = rm.accommodation_id;
    IF acc.owner_partner_id IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'FORBIDDEN: penginapan bukan milik Anda'; END IF;
    IF p_to < p_from THEN RAISE EXCEPTION 'VALIDATION_ERROR: to sebelum from'; END IF;
    IF p_to - p_from + 1 > 366 THEN RAISE EXCEPTION 'RANGE_TOO_LONG: maksimal 366 hari'; END IF;
    IF p_from < CURRENT_DATE THEN RAISE EXCEPTION 'PAST_DATE: tanggal lampau tidak dapat diubah'; END IF;
    IF NOT (p_patch ? 'total_rooms' OR p_patch ? 'price' OR p_patch ? 'closed') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: minimal satu dari total_rooms, price, closed';
    END IF;
    IF p_patch ? 'total_rooms' THEN
        v_total := (p_patch->>'total_rooms')::INT;
        IF v_total < 0 OR v_total > rm.total_rooms THEN RAISE EXCEPTION 'VALIDATION_ERROR: total_rooms harus 0..%', rm.total_rooms; END IF;
    END IF;
    IF p_patch ? 'price' AND jsonb_typeof(p_patch->'price') <> 'null' THEN
        v_price := (p_patch->>'price')::NUMERIC;
        IF v_price < 0 OR v_price = 'NaN'::numeric THEN RAISE EXCEPTION 'VALIDATION_ERROR: price tidak valid'; END IF;
    END IF;
    IF p_patch ? 'closed' THEN v_closed := (p_patch->>'closed')::BOOLEAN; END IF;

    -- pastikan baris ada, lalu kunci berurutan
    INSERT INTO room_calendar (room_id, calendar_date)
    SELECT p_room, d::date FROM generate_series(p_from, p_to, interval '1 day') d
    ON CONFLICT DO NOTHING;
    PERFORM 1 FROM room_calendar WHERE room_id = p_room AND calendar_date BETWEEN p_from AND p_to ORDER BY calendar_date FOR UPDATE;

    SELECT * INTO bad_row FROM room_calendar
     WHERE room_id = p_room AND calendar_date BETWEEN p_from AND p_to
       AND ((p_patch ? 'total_rooms' AND v_total < booked_rooms) OR (v_closed IS TRUE AND booked_rooms > 0))
     ORDER BY calendar_date LIMIT 1;
    IF FOUND THEN
        IF v_closed IS TRUE AND bad_row.booked_rooms > 0 THEN
            RAISE EXCEPTION 'HAS_BOOKINGS: % sudah ada % kamar terpesan', bad_row.calendar_date, bad_row.booked_rooms;
        END IF;
        RAISE EXCEPTION 'BELOW_BOOKED: % sudah ada % kamar terpesan', bad_row.calendar_date, bad_row.booked_rooms;
    END IF;

    UPDATE room_calendar SET
        total_rooms = CASE WHEN p_patch ? 'total_rooms' THEN v_total ELSE total_rooms END,
        price       = CASE WHEN p_patch ? 'price' THEN v_price ELSE price END,
        is_closed   = CASE WHEN p_patch ? 'closed' THEN v_closed ELSE is_closed END,
        updated_at  = CURRENT_TIMESTAMP
    WHERE room_id = p_room AND calendar_date BETWEEN p_from AND p_to;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM fn_refresh_available_rooms(p_room);
    RETURN n;
END $$;

-- ---------------------------------------------------------------------
-- 6. Reservasi kamar (checkin inklusif, checkout eksklusif) - atomik & idempoten
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_reserve_room(p_ref TEXT, p_room UUID, p_in DATE, p_out DATE, p_qty INT)
RETURNS room_reservations LANGUAGE plpgsql AS $$
DECLARE r room_reservations; rm accommodation_rooms; bad_date DATE; v_price NUMERIC;
BEGIN
    IF p_ref IS NULL OR p_ref = '' THEN RAISE EXCEPTION 'VALIDATION_ERROR: booking_ref wajib'; END IF;
    IF p_qty IS NULL OR p_qty < 1 THEN RAISE EXCEPTION 'VALIDATION_ERROR: quantity >= 1'; END IF;
    IF p_out <= p_in THEN RAISE EXCEPTION 'VALIDATION_ERROR: checkout harus setelah checkin'; END IF;

    SELECT * INTO r FROM room_reservations WHERE booking_ref = p_ref;
    IF FOUND THEN
        IF r.status = 'active' AND r.room_id = p_room AND r.checkin = p_in AND r.checkout = p_out AND r.quantity = p_qty THEN RETURN r; END IF;
        RAISE EXCEPTION 'BOOKING_REF_USED: booking_ref sudah dipakai';
    END IF;

    SELECT * INTO rm FROM accommodation_rooms WHERE room_id = p_room;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: kamar tidak ditemukan'; END IF;

    INSERT INTO room_calendar (room_id, calendar_date)
    SELECT p_room, d::date FROM generate_series(p_in, p_out - 1, interval '1 day') d ON CONFLICT DO NOTHING;
    PERFORM 1 FROM room_calendar WHERE room_id = p_room AND calendar_date >= p_in AND calendar_date < p_out ORDER BY calendar_date FOR UPDATE;

    SELECT calendar_date INTO bad_date FROM room_calendar
     WHERE room_id = p_room AND calendar_date >= p_in AND calendar_date < p_out
       AND (is_closed OR COALESCE(total_rooms, rm.total_rooms) - booked_rooms < p_qty)
     ORDER BY calendar_date LIMIT 1;
    IF bad_date IS NOT NULL THEN RAISE EXCEPTION 'NOT_AVAILABLE: kamar tidak cukup pada %', bad_date; END IF;

    SELECT SUM(COALESCE(price, rm.base_price)) * p_qty INTO v_price FROM room_calendar
     WHERE room_id = p_room AND calendar_date >= p_in AND calendar_date < p_out;
    UPDATE room_calendar SET booked_rooms = booked_rooms + p_qty, updated_at = CURRENT_TIMESTAMP
     WHERE room_id = p_room AND calendar_date >= p_in AND calendar_date < p_out;
    INSERT INTO room_reservations (booking_ref, room_id, checkin, checkout, quantity, total_price)
    VALUES (p_ref, p_room, p_in, p_out, p_qty, v_price) RETURNING * INTO r;
    PERFORM fn_refresh_available_rooms(p_room);
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION fn_cancel_room(p_ref TEXT)
RETURNS room_reservations LANGUAGE plpgsql AS $$
DECLARE r room_reservations;
BEGIN
    SELECT * INTO r FROM room_reservations WHERE booking_ref = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: reservasi tidak ditemukan'; END IF;
    IF r.status = 'cancelled' THEN RETURN r; END IF;
    PERFORM 1 FROM room_calendar WHERE room_id = r.room_id AND calendar_date >= r.checkin AND calendar_date < r.checkout ORDER BY calendar_date FOR UPDATE;
    UPDATE room_calendar SET booked_rooms = GREATEST(0, booked_rooms - r.quantity), updated_at = CURRENT_TIMESTAMP
     WHERE room_id = r.room_id AND calendar_date >= r.checkin AND calendar_date < r.checkout;
    UPDATE room_reservations SET status = 'cancelled' WHERE booking_ref = p_ref RETURNING * INTO r;
    PERFORM fn_refresh_available_rooms(r.room_id);
    RETURN r;
END $$;

-- ---------------------------------------------------------------------
-- 7. Extranet transportasi: atur kalender unit
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_set_transport_calendar(p_owner UUID, p_transport UUID, p_from DATE, p_to DATE, p_patch JSONB)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
    t transport_services; v_total INT; v_price NUMERIC; v_closed BOOLEAN; bad_row transport_calendar; n INT;
BEGIN
    SELECT * INTO t FROM transport_services WHERE transport_id = p_transport;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: layanan tidak ditemukan'; END IF;
    IF t.owner_partner_id IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'FORBIDDEN: layanan bukan milik Anda'; END IF;
    IF p_to < p_from THEN RAISE EXCEPTION 'VALIDATION_ERROR: to sebelum from'; END IF;
    IF p_to - p_from + 1 > 366 THEN RAISE EXCEPTION 'RANGE_TOO_LONG: maksimal 366 hari'; END IF;
    IF p_from < CURRENT_DATE THEN RAISE EXCEPTION 'PAST_DATE: tanggal lampau tidak dapat diubah'; END IF;
    IF NOT (p_patch ? 'units_total' OR p_patch ? 'price' OR p_patch ? 'closed') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: minimal satu dari units_total, price, closed';
    END IF;
    IF p_patch ? 'units_total' THEN
        v_total := (p_patch->>'units_total')::INT;
        IF v_total < 0 OR v_total > t.units_total THEN RAISE EXCEPTION 'VALIDATION_ERROR: units_total harus 0..%', t.units_total; END IF;
    END IF;
    IF p_patch ? 'price' AND jsonb_typeof(p_patch->'price') <> 'null' THEN
        v_price := (p_patch->>'price')::NUMERIC;
        IF v_price < 0 OR v_price = 'NaN'::numeric THEN RAISE EXCEPTION 'VALIDATION_ERROR: price tidak valid'; END IF;
    END IF;
    IF p_patch ? 'closed' THEN v_closed := (p_patch->>'closed')::BOOLEAN; END IF;

    INSERT INTO transport_calendar (transport_id, calendar_date)
    SELECT p_transport, d::date FROM generate_series(p_from, p_to, interval '1 day') d ON CONFLICT DO NOTHING;
    PERFORM 1 FROM transport_calendar WHERE transport_id = p_transport AND calendar_date BETWEEN p_from AND p_to ORDER BY calendar_date FOR UPDATE;

    SELECT * INTO bad_row FROM transport_calendar
     WHERE transport_id = p_transport AND calendar_date BETWEEN p_from AND p_to
       AND ((p_patch ? 'units_total' AND v_total < booked_units) OR (v_closed IS TRUE AND booked_units > 0))
     ORDER BY calendar_date LIMIT 1;
    IF FOUND THEN
        IF v_closed IS TRUE AND bad_row.booked_units > 0 THEN
            RAISE EXCEPTION 'HAS_BOOKINGS: % sudah ada % unit terpesan', bad_row.calendar_date, bad_row.booked_units;
        END IF;
        RAISE EXCEPTION 'BELOW_BOOKED: % sudah ada % unit terpesan', bad_row.calendar_date, bad_row.booked_units;
    END IF;

    UPDATE transport_calendar SET
        units_total = CASE WHEN p_patch ? 'units_total' THEN v_total ELSE units_total END,
        price       = CASE WHEN p_patch ? 'price' THEN v_price ELSE price END,
        is_closed   = CASE WHEN p_patch ? 'closed' THEN v_closed ELSE is_closed END,
        updated_at  = CURRENT_TIMESTAMP
    WHERE transport_id = p_transport AND calendar_date BETWEEN p_from AND p_to;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;

-- ---------------------------------------------------------------------
-- 8. Reservasi armada. per_day: start..end inklusif; per_hour/per_trip: hanya start.
--    p_multiplier = jumlah jam (per_hour) atau jumlah trip (per_trip); diabaikan untuk per_day.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_reserve_transport(p_ref TEXT, p_transport UUID, p_start DATE, p_end DATE, p_units INT, p_multiplier INT DEFAULT 1)
RETURNS transport_reservations LANGUAGE plpgsql AS $$
DECLARE r transport_reservations; t transport_services; v_end DATE; bad_date DATE; v_price NUMERIC; v_mult INT;
BEGIN
    IF p_ref IS NULL OR p_ref = '' THEN RAISE EXCEPTION 'VALIDATION_ERROR: booking_ref wajib'; END IF;
    IF p_units IS NULL OR p_units < 1 THEN RAISE EXCEPTION 'VALIDATION_ERROR: units >= 1'; END IF;

    SELECT * INTO t FROM transport_services WHERE transport_id = p_transport;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: layanan tidak ditemukan'; END IF;
    v_end := CASE WHEN t.price_unit = 'per_day' THEN COALESCE(p_end, p_start) ELSE p_start END;
    IF v_end < p_start THEN RAISE EXCEPTION 'VALIDATION_ERROR: end sebelum start'; END IF;
    v_mult := CASE WHEN t.price_unit = 'per_day' THEN 1 ELSE COALESCE(p_multiplier, 1) END;
    IF v_mult < 1 OR (t.price_unit = 'per_hour' AND v_mult > 24) THEN RAISE EXCEPTION 'VALIDATION_ERROR: jam/trip tidak valid'; END IF;

    SELECT * INTO r FROM transport_reservations WHERE booking_ref = p_ref;
    IF FOUND THEN
        IF r.status = 'active' AND r.transport_id = p_transport AND r.start_date = p_start AND r.end_date = v_end AND r.units = p_units THEN RETURN r; END IF;
        RAISE EXCEPTION 'BOOKING_REF_USED: booking_ref sudah dipakai';
    END IF;

    INSERT INTO transport_calendar (transport_id, calendar_date)
    SELECT p_transport, d::date FROM generate_series(p_start, v_end, interval '1 day') d ON CONFLICT DO NOTHING;
    PERFORM 1 FROM transport_calendar WHERE transport_id = p_transport AND calendar_date BETWEEN p_start AND v_end ORDER BY calendar_date FOR UPDATE;

    SELECT calendar_date INTO bad_date FROM transport_calendar
     WHERE transport_id = p_transport AND calendar_date BETWEEN p_start AND v_end
       AND (is_closed OR COALESCE(units_total, t.units_total) - booked_units < p_units)
     ORDER BY calendar_date LIMIT 1;
    IF bad_date IS NOT NULL THEN RAISE EXCEPTION 'NOT_AVAILABLE: unit tidak cukup pada %', bad_date; END IF;

    SELECT SUM(COALESCE(price, t.base_price)) * v_mult * p_units INTO v_price FROM transport_calendar
     WHERE transport_id = p_transport AND calendar_date BETWEEN p_start AND v_end;
    UPDATE transport_calendar SET booked_units = booked_units + p_units, updated_at = CURRENT_TIMESTAMP
     WHERE transport_id = p_transport AND calendar_date BETWEEN p_start AND v_end;
    INSERT INTO transport_reservations (booking_ref, transport_id, start_date, end_date, units, total_price)
    VALUES (p_ref, p_transport, p_start, v_end, p_units, v_price) RETURNING * INTO r;
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION fn_cancel_transport(p_ref TEXT)
RETURNS transport_reservations LANGUAGE plpgsql AS $$
DECLARE r transport_reservations;
BEGIN
    SELECT * INTO r FROM transport_reservations WHERE booking_ref = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: reservasi tidak ditemukan'; END IF;
    IF r.status = 'cancelled' THEN RETURN r; END IF;
    PERFORM 1 FROM transport_calendar WHERE transport_id = r.transport_id AND calendar_date BETWEEN r.start_date AND r.end_date ORDER BY calendar_date FOR UPDATE;
    UPDATE transport_calendar SET booked_units = GREATEST(0, booked_units - r.units), updated_at = CURRENT_TIMESTAMP
     WHERE transport_id = r.transport_id AND calendar_date BETWEEN r.start_date AND r.end_date;
    UPDATE transport_reservations SET status = 'cancelled' WHERE booking_ref = p_ref RETURNING * INTO r;
    RETURN r;
END $$;

-- ---------------------------------------------------------------------
-- 9. Pencarian untuk wisatawan
-- ---------------------------------------------------------------------
-- Penginapan: tipe kamar yang tersedia di SEMUA malam, untuk p_guests tamu
CREATE OR REPLACE FUNCTION fn_search_rooms(p_in DATE, p_out DATE, p_guests INT, p_local_only BOOLEAN DEFAULT FALSE)
RETURNS TABLE (accommodation_id UUID, accommodation_name VARCHAR, local_owned BOOLEAN, room_id UUID, room_type VARCHAR,
               rooms_needed INT, total_price NUMERIC)
LANGUAGE sql STABLE AS $$
    SELECT a.accommodation_id, a.name, a.local_owned, r.room_id, r.room_type, n.rooms_needed, q.total
    FROM accommodations a
    JOIN accommodation_rooms r ON r.accommodation_id = a.accommodation_id
    CROSS JOIN LATERAL (SELECT CEIL(p_guests::numeric / r.capacity)::INT AS rooms_needed) n
    CROSS JOIN LATERAL (
        SELECT MIN(c.available) AS min_avail, SUM(c.price) * n.rooms_needed AS total
        FROM fn_room_calendar(r.room_id, p_in, p_out - 1) c) q
    WHERE (NOT p_local_only OR a.local_owned) AND q.min_avail >= n.rooms_needed
    ORDER BY q.total;
$$;

-- Transportasi: layanan yang tersedia (per_day: start..end; lainnya: start) untuk p_pax penumpang
CREATE OR REPLACE FUNCTION fn_search_transport(p_start DATE, p_end DATE, p_pax INT, p_vehicle_type TEXT DEFAULT NULL, p_multiplier INT DEFAULT 1)
RETURNS TABLE (transport_id UUID, service_name VARCHAR, vehicle_type VARCHAR, rental_scheme VARCHAR, price_unit VARCHAR,
               units_needed INT, total_price NUMERIC)
LANGUAGE sql STABLE AS $$
    SELECT t.transport_id, t.service_name, t.vehicle_type, t.rental_scheme, t.price_unit, n.units_needed,
           q.price_sum * CASE WHEN t.price_unit = 'per_day' THEN 1 ELSE p_multiplier END * n.units_needed
    FROM transport_services t
    CROSS JOIN LATERAL (SELECT CEIL(p_pax::numeric / t.capacity)::INT AS units_needed) n
    CROSS JOIN LATERAL (
        SELECT MIN(c.available) AS min_avail, SUM(c.price) AS price_sum
        FROM fn_transport_calendar(t.transport_id, p_start,
             CASE WHEN t.price_unit = 'per_day' THEN COALESCE(p_end, p_start) ELSE p_start END) c) q
    WHERE (p_vehicle_type IS NULL OR lower(t.vehicle_type) = lower(p_vehicle_type)) AND q.min_avail >= n.units_needed
    ORDER BY 7;
$$;
