-- =====================================================================
-- NUSANTARAGO - SPRINT 5
-- Kalkulator Estimasi Rute Multi-Moda (first mile -> last mile)
--
-- Prasyarat : 01_extranet_calendar.sql (memakai transport_services & fn_transport_calendar).
-- Sifat     : tambahan (additive) & idempoten; tidak mengubah tabel yang sudah ada.
-- Model     : rute = rantai ruas (route_segments) antar simpul (route_nodes).
--             Ruas bertarif tetap (per penumpang / per kendaraan) atau tertaut ke armada
--             marketplace (transport_id) sehingga harga & ketersediaannya mengikuti kalender armada.
-- Logika sama dengan src/route.js: profil moda, jarak = haversine x faktor kelokan,
-- durasi = jarak / kecepatan + buffer, jumlah unit = CEIL(pax / kapasitas).
-- Pesan error : 'KODE: penjelasan' (KODE sama dengan kode error API Node).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Profil moda (satu sumber untuk kecepatan, faktor kelokan, dan waktu tunggu)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS route_mode_profiles (
    mode       VARCHAR(30) PRIMARY KEY,
    speed_kmh  NUMERIC(6,1) NOT NULL CHECK (speed_kmh > 0),
    circuity   NUMERIC(4,2) NOT NULL CHECK (circuity >= 1),
    buffer_min INTEGER      NOT NULL CHECK (buffer_min >= 0)
);
INSERT INTO route_mode_profiles (mode, speed_kmh, circuity, buffer_min) VALUES
    ('pesawat', 700, 1.05, 90), ('kereta', 80, 1.20, 30), ('bus', 45, 1.30, 20), ('mobil', 40, 1.30, 10),
    ('jip', 25, 1.30, 10), ('motor', 40, 1.30, 5), ('kapal', 25, 1.15, 30), ('jalan_kaki', 4.5, 1.20, 0)
ON CONFLICT (mode) DO UPDATE SET speed_kmh = EXCLUDED.speed_kmh, circuity = EXCLUDED.circuity, buffer_min = EXCLUDED.buffer_min;

-- ---------------------------------------------------------------------
-- 2. Simpul & ruas
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS route_nodes (
    node_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name             VARCHAR(150) NOT NULL,
    kind             VARCHAR(30)  NOT NULL,
    latitude         NUMERIC(10,7) NOT NULL,
    longitude        NUMERIC(10,7) NOT NULL,
    owner_partner_id UUID,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_route_node_kind CHECK (kind IN ('airport','port','station','terminal','village','destination','lodging')),
    CONSTRAINT chk_route_node_lat  CHECK (latitude  BETWEEN -90  AND 90),
    CONSTRAINT chk_route_node_lng  CHECK (longitude BETWEEN -180 AND 180)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_route_node_name ON route_nodes (lower(name));

CREATE TABLE IF NOT EXISTS route_segments (
    segment_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_node        UUID NOT NULL REFERENCES route_nodes(node_id) ON DELETE CASCADE,
    to_node          UUID NOT NULL REFERENCES route_nodes(node_id) ON DELETE CASCADE,
    mode             VARCHAR(30) NOT NULL REFERENCES route_mode_profiles(mode),
    name             VARCHAR(150),
    bidirectional    BOOLEAN NOT NULL DEFAULT TRUE,
    distance_km      NUMERIC(8,1),            -- NULL = dihitung dari koordinat
    duration_min     INTEGER,                 -- NULL = dihitung dari jarak & kecepatan moda
    fare_per_pax     NUMERIC(12,2),           -- tarif tetap per penumpang (pesawat, kereta, bus)
    fare_per_vehicle NUMERIC(12,2),           -- tarif carter per kendaraan (wajib bersama capacity)
    capacity         INTEGER,
    transport_id     UUID REFERENCES transport_services(transport_id) ON DELETE CASCADE, -- harga & stok dari armada marketplace
    owner_partner_id UUID,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_seg_nodes     CHECK (from_node <> to_node),
    CONSTRAINT chk_seg_distance  CHECK (distance_km IS NULL OR distance_km > 0),
    CONSTRAINT chk_seg_duration  CHECK (duration_min IS NULL OR duration_min >= 1),
    CONSTRAINT chk_seg_fare_pax  CHECK (fare_per_pax IS NULL OR (fare_per_pax >= 0 AND fare_per_pax <> 'NaN'::numeric)),
    CONSTRAINT chk_seg_fare_veh  CHECK (fare_per_vehicle IS NULL OR (fare_per_vehicle >= 0 AND fare_per_vehicle <> 'NaN'::numeric)),
    CONSTRAINT chk_seg_capacity  CHECK (capacity IS NULL OR capacity >= 1),
    CONSTRAINT chk_seg_cap_pair  CHECK ((fare_per_vehicle IS NULL) = (capacity IS NULL)),
    CONSTRAINT chk_seg_one_price CHECK (num_nonnulls(fare_per_pax, fare_per_vehicle, transport_id) <= 1),
    CONSTRAINT chk_seg_has_price CHECK (mode = 'jalan_kaki' OR num_nonnulls(fare_per_pax, fare_per_vehicle, transport_id) = 1),
    CONSTRAINT uq_route_segment  UNIQUE (from_node, to_node, mode, name)
);
CREATE INDEX IF NOT EXISTS idx_route_seg_from ON route_segments (from_node);
CREATE INDEX IF NOT EXISTS idx_route_seg_to   ON route_segments (to_node);

-- Moda ruas harus sama dengan jenis armada yang ditautkan
CREATE OR REPLACE FUNCTION trg_route_segment_mode() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
    IF NEW.transport_id IS NOT NULL THEN
        SELECT lower(vehicle_type) INTO v FROM transport_services WHERE transport_id = NEW.transport_id;
        IF v IS DISTINCT FROM NEW.mode THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: mode ruas (%) harus sama dengan jenis armada (%)', NEW.mode, v;
        END IF;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS route_segment_mode ON route_segments;
CREATE TRIGGER route_segment_mode BEFORE INSERT OR UPDATE ON route_segments FOR EACH ROW EXECUTE FUNCTION trg_route_segment_mode();

-- ---------------------------------------------------------------------
-- 3. Fungsi
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_haversine_km(lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION, lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION)
RETURNS DOUBLE PRECISION LANGUAGE sql IMMUTABLE AS $$
    SELECT 2 * 6371.0088 * asin(sqrt(
        power(sin(radians(lat2 - lat1) / 2), 2) +
        cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

-- Semua ruas berarah (ruas dua arah muncul dua kali) lengkap dengan durasi & biaya untuk p_pax penumpang.
-- p_date diisi  : ruas armada memakai harga kalender hari itu dan dibuang bila unit tidak cukup/ditutup.
-- p_date kosong : ruas armada memakai harga dasar tanpa cek ketersediaan.
CREATE OR REPLACE FUNCTION fn_route_edges(p_pax INT, p_date DATE DEFAULT NULL, p_modes TEXT[] DEFAULT NULL)
RETURNS TABLE (segment_id UUID, from_node UUID, to_node UUID, mode VARCHAR, name VARCHAR,
               distance_km NUMERIC, travel_min INT, buffer_min INT, duration_min INT, cost NUMERIC, units INT)
LANGUAGE sql STABLE AS $$
    WITH dir AS (
        SELECT s.*, s.from_node AS a, s.to_node AS b FROM route_segments s
        UNION ALL
        SELECT s.*, s.to_node, s.from_node FROM route_segments s WHERE s.bidirectional
    ),
    base AS (
        SELECT d.segment_id, d.a, d.b, d.mode, d.name, d.fare_per_pax, d.fare_per_vehicle, d.capacity, d.transport_id, p.buffer_min,
               COALESCE(d.distance_km, round((fn_haversine_km(na.latitude::float8, na.longitude::float8, nb.latitude::float8, nb.longitude::float8) * p.circuity)::numeric, 1)) AS dist,
               p.speed_kmh
        FROM dir d
        JOIN route_nodes na ON na.node_id = d.a
        JOIN route_nodes nb ON nb.node_id = d.b
        JOIN route_mode_profiles p ON p.mode = d.mode
        WHERE p_modes IS NULL OR d.mode = ANY (p_modes)
    ),
    timed AS (
        SELECT b.*, COALESCE(s.duration_min, GREATEST(1, round(b.dist / b.speed_kmh * 60)::int)) AS tmin
        FROM base b JOIN route_segments s ON s.segment_id = b.segment_id
    ),
    priced AS (
        SELECT t.segment_id, t.a, t.b, t.mode, t.name, t.dist, t.tmin, t.buffer_min,
               CASE WHEN t.transport_id IS NOT NULL THEN CEIL(p_pax::numeric / ts.capacity)::int
                    WHEN t.fare_per_vehicle IS NOT NULL THEN CEIL(p_pax::numeric / t.capacity)::int END AS units,
               CASE
                 WHEN t.transport_id IS NOT NULL THEN
                      CEIL(p_pax::numeric / ts.capacity) * COALESCE(q.price_sum, ts.base_price)
                      * CASE ts.price_unit WHEN 'per_hour' THEN LEAST(24, GREATEST(1, CEIL(t.tmin / 60.0))) ELSE 1 END
                 WHEN t.fare_per_vehicle IS NOT NULL THEN CEIL(p_pax::numeric / t.capacity) * t.fare_per_vehicle
                 WHEN t.fare_per_pax IS NOT NULL THEN t.fare_per_pax * p_pax
                 ELSE 0 END AS cost,
               (t.transport_id IS NULL OR (ts.capacity * CEIL(p_pax::numeric / ts.capacity) >= p_pax AND
                    (p_date IS NULL OR COALESCE(q.min_avail >= CEIL(p_pax::numeric / ts.capacity), FALSE)))) AS usable
        FROM timed t
        LEFT JOIN transport_services ts ON ts.transport_id = t.transport_id
        LEFT JOIN LATERAL (
            SELECT MIN(c.available) AS min_avail, SUM(c.price) AS price_sum
            FROM fn_transport_calendar(t.transport_id, p_date, p_date) c
            WHERE p_date IS NOT NULL AND t.transport_id IS NOT NULL) q ON TRUE
    )
    SELECT segment_id, a, b, mode, name, dist, tmin, buffer_min, tmin + buffer_min, cost, units
    FROM priced WHERE usable;
$$;

-- Rute terbaik (satu baris per ruas, urut leg_no). p_optimize: fastest | cheapest | fewest_transfers
-- Rantai ditelusuri sebagai jalur sederhana (tanpa mengunjungi simpul dua kali), maksimal p_max_transfers + 1 ruas.
CREATE OR REPLACE FUNCTION fn_estimate_route(p_from UUID, p_to UUID, p_pax INT DEFAULT 1, p_optimize TEXT DEFAULT 'fastest',
                                             p_max_transfers INT DEFAULT 3, p_date DATE DEFAULT NULL, p_modes TEXT[] DEFAULT NULL)
RETURNS TABLE (leg_no INT, segment_id UUID, from_name VARCHAR, to_name VARCHAR, mode VARCHAR, distance_km NUMERIC,
               travel_min INT, buffer_min INT, duration_min INT, cost NUMERIC, units INT, total_duration_min INT, total_cost NUMERIC)
LANGUAGE plpgsql STABLE AS $$
DECLARE v_best RECORD;
BEGIN
    IF p_pax IS NULL OR p_pax < 1 OR p_pax > 500 THEN RAISE EXCEPTION 'VALIDATION_ERROR: pax harus 1..500'; END IF;
    IF p_optimize NOT IN ('fastest','cheapest','fewest_transfers') THEN RAISE EXCEPTION 'VALIDATION_ERROR: optimize tidak dikenal'; END IF;
    IF p_max_transfers IS NULL OR p_max_transfers < 0 OR p_max_transfers > 6 THEN RAISE EXCEPTION 'VALIDATION_ERROR: max_transfers harus 0..6'; END IF;
    IF p_date IS NOT NULL AND p_date < CURRENT_DATE THEN RAISE EXCEPTION 'PAST_DATE: date tidak boleh sebelum hari ini'; END IF;
    IF NOT EXISTS (SELECT 1 FROM route_nodes WHERE node_id = p_from) OR NOT EXISTS (SELECT 1 FROM route_nodes WHERE node_id = p_to) THEN
        RAISE EXCEPTION 'NOT_FOUND: simpul asal/tujuan tidak ditemukan'; END IF;
    IF p_from = p_to THEN RAISE EXCEPTION 'SAME_LOCATION: asal dan tujuan sama'; END IF;

    WITH RECURSIVE e AS MATERIALIZED (SELECT * FROM fn_route_edges(p_pax, p_date, p_modes)),
    walk AS (
        SELECT p_from AS node, 0 AS legs, ARRAY[p_from] AS nodes, ARRAY[]::UUID[] AS segs, 0 AS dur, 0::NUMERIC AS cost
        UNION ALL
        SELECT e.to_node, w.legs + 1, w.nodes || e.to_node, w.segs || e.segment_id, w.dur + e.duration_min, w.cost + e.cost
        FROM walk w JOIN e ON e.from_node = w.node
        WHERE w.legs < p_max_transfers + 1 AND NOT (e.to_node = ANY (w.nodes))
    )
    SELECT w.nodes, w.segs, w.dur, w.cost INTO v_best
    FROM walk w WHERE w.node = p_to
    ORDER BY CASE p_optimize WHEN 'fastest' THEN w.dur WHEN 'cheapest' THEN w.cost::float8 ELSE w.legs END,
             CASE p_optimize WHEN 'fastest' THEN w.cost::float8 WHEN 'cheapest' THEN w.dur ELSE w.dur END,
             CASE p_optimize WHEN 'fewest_transfers' THEN w.cost::float8 ELSE w.legs END,
             w.segs::text
    LIMIT 1;

    IF v_best IS NULL THEN
        RAISE EXCEPTION 'NO_ROUTE: tidak ada rute dengan batas % transit', p_max_transfers;
    END IF;

    RETURN QUERY
    SELECT (u.i)::INT, ed.segment_id, na.name, nb.name, ed.mode, ed.distance_km, ed.travel_min, ed.buffer_min, ed.duration_min, ed.cost, ed.units,
           v_best.dur, v_best.cost
    FROM unnest(v_best.segs) WITH ORDINALITY AS u(seg, i)
    JOIN fn_route_edges(p_pax, p_date, p_modes) ed
      ON ed.segment_id = u.seg AND ed.from_node = v_best.nodes[u.i] AND ed.to_node = v_best.nodes[u.i + 1]
    JOIN route_nodes na ON na.node_id = ed.from_node
    JOIN route_nodes nb ON nb.node_id = ed.to_node
    ORDER BY u.i;
END $$;
