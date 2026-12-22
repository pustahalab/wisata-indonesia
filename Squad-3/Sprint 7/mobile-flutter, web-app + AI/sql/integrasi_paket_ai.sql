-- =====================================================================
-- NusantaraGo - Sprint 7 - Squad 3 (Issue #33)
-- Penulis: Vicentius Elang Krisnanto (202404560025) & Bintang Neera
-- Modul  : Integrasi Rekomendasi Paket Tur ke Output Rencana Perjalanan AI
--
-- Berkas SQL tunggal (Skema PostGIS + JSONB + View + Seed Data Idempoten).
-- Prasyarat:
--   Jalankan terlebih dahulu Squad-3/Sprint 1/SQL/nusantarago_sprint1.sql
--   agar tabel induk (users, partners, destinations, accommodations,
--   accommodation_rooms, transport_services, bookings) tersedia.
-- =====================================================================

-- =====================================================================
-- BAGIAN A. EKSTENSI NON-DESTRUKTIF, TABEL AI ITINERARY, DAN VIEW
-- =====================================================================

-- 1. Pastikan kolom spasial dan metrik transport_services tersedia
--    (aman walaupun SQL Sprint 6 belum dijalankan terpisah)
ALTER TABLE transport_services
    ADD COLUMN IF NOT EXISTS coordinates     GEOMETRY(Point, 4326),
    ADD COLUMN IF NOT EXISTS hub_name        VARCHAR(150) NOT NULL DEFAULT 'Titik Jemput Lokal',
    ADD COLUMN IF NOT EXISTS rating_avg      NUMERIC(3,2) NOT NULL DEFAULT 4.60,
    ADD COLUMN IF NOT EXISTS comfort_score   NUMERIC(4,2) NOT NULL DEFAULT 7.50,
    ADD COLUMN IF NOT EXISTS available_units INT NOT NULL DEFAULT 4,
    ADD COLUMN IF NOT EXISTS is_active       BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
    ALTER TABLE transport_services
        ADD CONSTRAINT chk_transport_rating_range
            CHECK (rating_avg >= 0.0 AND rating_avg <= 5.0),
        ADD CONSTRAINT chk_transport_comfort_range
            CHECK (comfort_score >= 1.0 AND comfort_score <= 10.0),
        ADD CONSTRAINT chk_transport_units_non_neg
            CHECK (available_units >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_transport_services_coordinates
    ON transport_services USING GIST (coordinates);

-- 2. Tabel penyimpanan output rencana perjalanan AI (Gemini / Fallback Lokal)
CREATE TABLE IF NOT EXISTS ai_itinerary_plans (
    id                         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id                    UUID REFERENCES users(id) ON DELETE SET NULL,
    destination_id             UUID NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
    days_count                 INT NOT NULL,
    pax_count                  INT NOT NULL,
    max_radius_km              NUMERIC(5,2) NOT NULL DEFAULT 8.00,
    profile_code               VARCHAR(30) NOT NULL DEFAULT 'seimbang',
    travel_style               VARCHAR(160) NOT NULL DEFAULT '',
    ai_source                  VARCHAR(60) NOT NULL DEFAULT 'fallback-local',
    title                      VARCHAR(200) NOT NULL,
    summary                    TEXT NOT NULL,
    recommended_package_reason TEXT NOT NULL,
    itinerary_days             JSONB NOT NULL DEFAULT '[]'::jsonb,
    tips                       JSONB NOT NULL DEFAULT '[]'::jsonb,
    recommended_packages       JSONB NOT NULL DEFAULT '[]'::jsonb,
    spearman_rho               NUMERIC(5,4) NOT NULL DEFAULT 1.0000,
    created_at                 TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_ai_plan_days CHECK (days_count >= 1 AND days_count <= 14),
    CONSTRAINT chk_ai_plan_pax CHECK (pax_count >= 1 AND pax_count <= 50),
    CONSTRAINT chk_ai_plan_radius CHECK (max_radius_km > 0 AND max_radius_km <= 50),
    CONSTRAINT chk_ai_plan_profile
        CHECK (profile_code IN ('seimbang', 'hemat', 'terdekat', 'nyaman'))
);

CREATE INDEX IF NOT EXISTS idx_ai_itinerary_plans_dest
    ON ai_itinerary_plans (destination_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_itinerary_plans_days_gin
    ON ai_itinerary_plans USING GIN (itinerary_days);

-- 3. Tabel relasi hasil AI ke Top paket kombinasi SPK (Penginapan x Armada)
CREATE TABLE IF NOT EXISTS ai_itinerary_package_links (
    id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ai_itinerary_id          UUID NOT NULL REFERENCES ai_itinerary_plans(id) ON DELETE CASCADE,
    room_id                  UUID NOT NULL REFERENCES accommodation_rooms(id) ON DELETE CASCADE,
    transport_id             UUID NOT NULL REFERENCES transport_services(id) ON DELETE CASCADE,
    rank_position            INT NOT NULL,
    match_score_pct          NUMERIC(5,2) NOT NULL,
    saw_score                NUMERIC(6,4) NOT NULL,
    topsis_score             NUMERIC(6,4) NOT NULL,
    total_distance_km        NUMERIC(6,2) NOT NULL,
    estimated_travel_minutes INT NOT NULL,
    final_total              NUMERIC(14,2) NOT NULL,
    cost_saved               NUMERIC(14,2) NOT NULL DEFAULT 0,
    recommendation_label     VARCHAR(60) NOT NULL,
    created_at               TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_ai_itinerary_pkg_link
        UNIQUE (ai_itinerary_id, room_id, transport_id),
    CONSTRAINT chk_ai_link_rank CHECK (rank_position > 0),
    CONSTRAINT chk_ai_link_match_pct CHECK (match_score_pct >= 0 AND match_score_pct <= 100),
    CONSTRAINT chk_ai_link_amounts CHECK (final_total >= 0 AND cost_saved >= 0)
);

CREATE INDEX IF NOT EXISTS idx_ai_pkg_links_lookup
    ON ai_itinerary_package_links (ai_itinerary_id, rank_position);

-- 4. Tabel konversi pemesanan 1 klik langsung dari output rencana perjalanan AI
CREATE TABLE IF NOT EXISTS ai_one_click_bookings (
    id                     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_code           VARCHAR(32) UNIQUE NOT NULL,
    booking_id             UUID REFERENCES bookings(id) ON DELETE SET NULL,
    ai_itinerary_id        UUID REFERENCES ai_itinerary_plans(id) ON DELETE SET NULL,
    destination_id         UUID NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
    room_id                UUID NOT NULL REFERENCES accommodation_rooms(id) ON DELETE RESTRICT,
    transport_id           UUID NOT NULL REFERENCES transport_services(id) ON DELETE RESTRICT,
    pax_count              INT NOT NULL,
    days_count             INT NOT NULL,
    nights                 INT NOT NULL,
    rooms_needed           INT NOT NULL,
    vehicles_needed        INT NOT NULL,
    ticket_subtotal        NUMERIC(14,2) NOT NULL,
    accommodation_subtotal NUMERIC(14,2) NOT NULL,
    transport_subtotal     NUMERIC(14,2) NOT NULL,
    combo_discount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    group_discount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    final_total            NUMERIC(14,2) NOT NULL,
    cost_saved             NUMERIC(14,2) NOT NULL DEFAULT 0,
    status                 VARCHAR(30) NOT NULL DEFAULT 'confirmed',
    created_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_ai_booking_qty
        CHECK (pax_count > 0 AND days_count > 0 AND nights > 0 AND rooms_needed > 0 AND vehicles_needed > 0),
    CONSTRAINT chk_ai_booking_amounts
        CHECK (
            ticket_subtotal >= 0
            AND accommodation_subtotal >= 0
            AND transport_subtotal >= 0
            AND combo_discount >= 0
            AND group_discount >= 0
            AND final_total >= 0
            AND cost_saved >= 0
        ),
    CONSTRAINT chk_ai_booking_status
        CHECK (status IN ('pending', 'confirmed', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_ai_one_click_bookings_dest
    ON ai_one_click_bookings (destination_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_ai_one_click_bookings_updated_at ON ai_one_click_bookings;
CREATE TRIGGER trg_ai_one_click_bookings_updated_at
    BEFORE UPDATE ON ai_one_click_bookings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. View gabungan: output rencana AI beserta paket 1-klik yang tertaut
CREATE OR REPLACE VIEW v_ai_itinerary_one_click_packages AS
SELECT
    p.id AS ai_itinerary_id,
    p.title AS itinerary_title,
    p.ai_source,
    p.profile_code,
    p.travel_style,
    p.days_count,
    p.pax_count,
    p.spearman_rho,
    d.id AS destination_id,
    d.name AS destination_name,
    d.address AS destination_address,
    l.rank_position,
    l.match_score_pct,
    l.recommendation_label,
    l.saw_score,
    l.topsis_score,
    l.total_distance_km,
    l.estimated_travel_minutes,
    l.final_total,
    l.cost_saved,
    a.id AS accommodation_id,
    a.name AS accommodation_name,
    r.id AS room_id,
    r.room_name,
    r.capacity_pax,
    r.total_stock AS available_rooms,
    t.id AS transport_id,
    t.vehicle_type,
    t.model_name,
    t.hub_name,
    t.available_units,
    p.created_at
FROM ai_itinerary_plans p
JOIN ai_itinerary_package_links l ON l.ai_itinerary_id = p.id
JOIN destinations d ON d.id = p.destination_id
JOIN accommodation_rooms r ON r.id = l.room_id
JOIN accommodations a ON a.id = r.accommodation_id
JOIN transport_services t ON t.id = l.transport_id
ORDER BY p.created_at DESC, l.rank_position ASC;


-- =====================================================================
-- BAGIAN B. DATA SEED IDEMPOTEN (MENYAMBUNG UUID SPRINT 1, 5, DAN 6)
-- =====================================================================

-- 6. Destinasi (Kawah Ijen dari Sprint 1 + Tegallalang & Dieng)
INSERT INTO destinations
    (id, managed_by_partner_id, name, slug, province_id, regency_id, category,
     coordinates, address, description, status)
VALUES
    ('33333333-3333-4333-8333-333333333302',
     '22222222-2222-4222-8222-222222222222',
     'Desa Wisata Tegallalang', 'desa-wisata-tegallalang', 51, 5104, 'Budaya',
     ST_SetSRID(ST_MakePoint(115.2793, -8.4312), 4326),
     'Tegallalang, Gianyar, Bali',
     'Kawasan terasering sawah subak dan desa budaya pengrajin Ubud.', 'approved'),
    ('33333333-3333-4333-8333-333333333303',
     '22222222-2222-4222-8222-222222222222',
     'Dataran Tinggi Dieng', 'dataran-tinggi-dieng', 33, 3307, 'Alam',
     ST_SetSRID(ST_MakePoint(109.9086, -7.2044), 4326),
     'Kejajar, Wonosobo, Jawa Tengah',
     'Kawasan wisata dataran tinggi dengan panorama sunrise Sikunir dan telaga vulkanik.', 'approved')
ON CONFLICT (slug) DO NOTHING;

-- 7. Tiket Masuk Destinasi
INSERT INTO destination_tickets
    (id, destination_id, visitor_type, day_type, price, daily_quota, is_active)
VALUES
    ('d1111111-1111-4111-8111-111111111101', '33333333-3333-4333-8333-333333333333',
     'domestic', 'weekday', 100000, 250, TRUE),
    ('d1111111-1111-4111-8111-111111111102', '33333333-3333-4333-8333-333333333302',
     'domestic', 'weekday', 50000, 400, TRUE),
    ('d1111111-1111-4111-8111-111111111103', '33333333-3333-4333-8333-333333333303',
     'domestic', 'weekday', 75000, 300, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 8. Properti & Kamar Penginapan Lokal (selaras UUID Sprint 5 & 6)
INSERT INTO accommodations (id, partner_id, name, property_type, coordinates, address)
VALUES
    ('44444444-4444-4444-8444-444444444402', '22222222-2222-4222-8222-222222222222',
     'Banyuanyar Heritage Homestay', 'homestay', ST_SetSRID(ST_MakePoint(114.2485, -8.0620), 4326), 'Tamansari, Licin, Banyuwangi'),
    ('44444444-4444-4444-8444-444444444403', '22222222-2222-4222-8222-222222222222',
     'Ijen Crater Glamping Camp', 'glamping', ST_SetSRID(ST_MakePoint(114.2440, -8.0595), 4326), 'Paltuding, Licin, Banyuwangi'),
    ('44444444-4444-4444-8444-444444444501', '22222222-2222-4222-8222-222222222222',
     'Pondok Dewi Tegallalang', 'homestay', ST_SetSRID(ST_MakePoint(115.2760, -8.4350), 4326), 'Jl. Raya Tegallalang, Gianyar'),
    ('44444444-4444-4444-8444-444444444601', '22222222-2222-4222-8222-222222222222',
     'Homestay Sikunir Warga', 'homestay', ST_SetSRID(ST_MakePoint(109.9110, -7.2070), 4326), 'Desa Sembungan, Kejajar')
ON CONFLICT (id) DO NOTHING;

INSERT INTO accommodation_rooms
    (id, accommodation_id, room_name, capacity_pax, base_price_per_night, total_stock)
VALUES
    ('55555555-5555-4555-8555-555555555502', '44444444-4444-4444-8444-444444444402', 'Kamar Keluarga', 3, 520000, 6),
    ('55555555-5555-4555-8555-555555555503', '44444444-4444-4444-8444-444444444403', 'Dome Tenda Panorama', 2, 780000, 4),
    ('55555555-5555-4555-8555-555555555601', '44444444-4444-4444-8444-444444444501', 'Kamar Taman', 2, 400000, 7),
    ('55555555-5555-4555-8555-555555555701', '44444444-4444-4444-8444-444444444601', 'Kamar Standar Hangat', 2, 280000, 8)
ON CONFLICT (id) DO NOTHING;

-- 9. Lengkapi koordinat armada & tambahkan armada lokal
UPDATE transport_services
SET
    coordinates     = ST_SetSRID(ST_MakePoint(114.2465, -8.0608), 4326),
    hub_name        = 'Basecamp Jeep Paltuding Licin',
    rating_avg      = 4.85,
    comfort_score   = 8.40,
    available_units = 5,
    is_active       = TRUE
WHERE id = '66666666-6666-4666-8666-666666666666'
  AND coordinates IS NULL;

INSERT INTO transport_services
    (id, partner_id, vehicle_type, model_name, capacity_passengers, rental_scheme,
     price_per_day, coordinates, hub_name, rating_avg, comfort_score, available_units, is_active)
VALUES
    ('66666666-6666-4666-8666-666666666603', '22222222-2222-4222-8222-222222222222',
     'motorbike', 'Kawasaki KLX 150 Trail', 2, 'self_drive', 180000,
     ST_SetSRID(ST_MakePoint(114.2508, -8.0640), 4326),
     'Pos Motor Jambu Licin', 4.50, 6.80, 9, TRUE),
    ('66666666-6666-4666-8666-666666666703', '22222222-2222-4222-8222-222222222222',
     'motorbike', 'Yamaha NMAX 155', 2, 'self_drive', 135000,
     ST_SetSRID(ST_MakePoint(115.2775, -8.4352), 4326),
     'Kios Skuter Subak', 4.65, 7.20, 12, TRUE),
    ('66666666-6666-4666-8666-666666666803', '22222222-2222-4222-8222-222222222222',
     'motorbike', 'Honda Vario 160', 2, 'self_drive', 120000,
     ST_SetSRID(ST_MakePoint(109.9050, -7.2010), 4326),
     'Garasi Motor Kejajar', 4.55, 6.90, 10, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 10. Seed 3 rencana perjalanan AI contoh beserta tautan paket 1-klik
INSERT INTO ai_itinerary_plans
    (id, destination_id, days_count, pax_count, max_radius_km, profile_code,
     travel_style, ai_source, title, summary, recommended_package_reason,
     itinerary_days, tips, spearman_rho)
VALUES
    ('a7111111-1111-4111-8111-111111111101',
     '33333333-3333-4333-8333-333333333333',
     2, 2, 8.00, 'seimbang', 'Foto sunrise dan pendakian santai', 'fallback-local',
     'Rencana Perjalanan AI 2H1M di Kawah Ijen',
     'Itinerary 2 hari untuk 2 peserta di Kawah Ijen (Banyuwangi) yang terhubung langsung ke paket rekomendasi SPK peringkat #1.',
     'Memiliki skor kecocokan tertinggi dengan jarak pendek menuju Paltuding dan penghematan biaya bundling.',
     '[
       {"day": 1, "theme": "Kedatangan & Eksplorasi Blue Fire", "activities": [
         {"time": "08:30", "activity": "Penjemputan peserta (2 orang) di Pos Motor Jambu Licin", "location": "Pos Motor Jambu Licin", "packageNote": "Armada Kawasaki KLX 150 Trail siap dipakai."},
         {"time": "12:00", "activity": "Check-in & istirahat di Homestay", "location": "Tamansari, Licin", "packageNote": "Akses cepat menuju jalur Paltuding."}
       ]},
       {"day": 2, "theme": "Sunrise Kawah Ijen & Kepulangan", "activities": [
         {"time": "01:30", "activity": "Pendakian dini hari menyaksikan Blue Fire & danau kawah", "location": "Kawah Ijen", "packageNote": "Waktu tempuh hemat dari penginapan terdekat."},
         {"time": "11:00", "activity": "Check-out & pengantaran pulang", "location": "Pos Motor Jambu Licin", "packageNote": "Termasuk diskon paket 5% otomatis."}
       ]}
     ]'::jsonb,
     '["Bawa jaket penahan angin dan masker pendakian.", "Pesan paket 1 klik agar ketersediaan kamar langsung terkunci."]'::jsonb,
     0.9429),
    ('a7222222-2222-4222-8222-222222222201',
     '33333333-3333-4333-8333-333333333302',
     3, 2, 8.00, 'hemat', 'Budaya lokal dan kuliner', 'fallback-local',
     'Rencana Perjalanan AI 3H2M di Desa Wisata Tegallalang',
     'Itinerary budaya dan kuliner 3 hari di Gianyar dengan integrasi penginapan Pondok Dewi Tegallalang dan skuter subak.',
     'Biaya paling efisien dengan jarak kombinasi hanya 1,05 km dari pusat terasering.',
     '[
       {"day": 1, "theme": "Kedatangan & Jalan Santai Subak", "activities": [
         {"time": "09:00", "activity": "Serah terima armada Yamaha NMAX 155", "location": "Kios Skuter Subak", "packageNote": "Hemat biaya transportasi harian."},
         {"time": "14:00", "activity": "Eksplorasi terasering Ceking & kopi lokal", "location": "Tegallalang", "packageNote": "Hanya sekitar 0,5 km dari penginapan."}
       ]}
     ]'::jsonb,
     '["Datang ke terasering sebelum pukul 08:30 untuk cahaya terbaik."]'::jsonb,
     0.9500),
    ('a7333333-3333-4333-8333-333333333301',
     '33333333-3333-4333-8333-333333333303',
     2, 2, 8.00, 'terdekat', 'Sunrise Sikunir', 'fallback-local',
     'Rencana Perjalanan AI 2H1M di Dataran Tinggi Dieng',
     'Itinerary sunrise dataran tinggi dengan akses terdekat dari Homestay Sikunir Warga menuju Bukit Sikunir.',
     'Jarak gabungan di bawah 1 km untuk menghemat waktu persiapan dini hari.',
     '[
       {"day": 1, "theme": "Tiba di Kejajar & Telaga Warna", "activities": [
         {"time": "10:00", "activity": "Penjemputan armada Honda Vario 160", "location": "Garasi Motor Kejajar", "packageNote": "Jemput dekat desa sembungan."},
         {"time": "15:00", "activity": "Kunjungan Telaga Warna & kuliner hangat", "location": "Dieng", "packageNote": "Terintegrasi dengan akomodasi paket."}
       ]}
     ]'::jsonb,
     '["Siapkan pakaian hangat karena suhu pagi bisa di bawah 10 C."]'::jsonb,
     0.9200)
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_itinerary_package_links
    (id, ai_itinerary_id, room_id, transport_id, rank_position, match_score_pct,
     saw_score, topsis_score, total_distance_km, estimated_travel_minutes,
     final_total, cost_saved, recommendation_label)
VALUES
    ('b7111111-1111-4111-8111-111111111101',
     'a7111111-1111-4111-8111-111111111101',
     '55555555-5555-4555-8555-555555555555',
     '66666666-6666-4666-8666-666666666603',
     1, 93.50, 0.8610, 0.7420, 2.02, 10, 875500, 34500, 'Rekomendasi Utama'),
    ('b7222222-2222-4222-8222-222222222201',
     'a7222222-2222-4222-8222-222222222201',
     '55555555-5555-4555-8555-555555555601',
     '66666666-6666-4666-8666-666666666703',
     1, 95.20, 0.8840, 0.7810, 1.05, 8, 1244750, 60250, 'Rekomendasi Utama'),
    ('b7333333-3333-4333-8333-333333333301',
     'a7333333-3333-4333-8333-333333333301',
     '55555555-5555-4555-8555-555555555701',
     '66666666-6666-4666-8666-666666666803',
     1, 94.10, 0.8750, 0.7680, 0.94, 8, 644000, 26000, 'Rekomendasi Utama')
ON CONFLICT (ai_itinerary_id, room_id, transport_id) DO NOTHING;

-- 11. Seed 1 contoh transaksi Pesan 1 Klik dari output AI
INSERT INTO ai_one_click_bookings
    (id, booking_code, ai_itinerary_id, destination_id, room_id, transport_id,
     pax_count, days_count, nights, rooms_needed, vehicles_needed,
     ticket_subtotal, accommodation_subtotal, transport_subtotal,
     combo_discount, group_discount, final_total, cost_saved, status)
VALUES
    ('e7111111-1111-4111-8111-111111111101',
     'NG-AI-20261222-001',
     'a7111111-1111-4111-8111-111111111101',
     '33333333-3333-4333-8333-333333333333',
     '55555555-5555-4555-8555-555555555555',
     '66666666-6666-4666-8666-666666666603',
     2, 2, 1, 1, 1,
     200000, 350000, 360000, 35500, 0, 874500, 35500, 'confirmed')
ON CONFLICT (booking_code) DO NOTHING;

-- =====================================================================
-- Selesai. Verifikasi cepat setelah dimuat:
--   SELECT itinerary_title, destination_name, accommodation_name,
--          model_name, match_score_pct, final_total
--   FROM v_ai_itinerary_one_click_packages;
-- =====================================================================
