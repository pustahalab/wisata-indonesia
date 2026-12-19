-- Data uji besar untuk audit API #36
-- Isinya data palsu (nama "[UJI] ...", slug "uji-destinasi-..."), jangan dijalankan di database tim.
-- Default 5000 destinasi, 2500 penginapan, 1250 transportasi, 500 paket.
-- Bisa diubah: psql ... -v jumlah=10000 -f 01_seed_data_besar.sql
-- Sebagian data sengaja ditaruh dekat Tugu Yogyakarta biar nearby & proximity dapat hasil banyak.
-- Jalankan setelah schema.sql, tabel Squad 4, 00_tabel_paket_uji.sql, dan
-- sprint-4/integrasi/sql/01_destination_rekomendasi.sql.

\if :{?jumlah}
\else
  \set jumlah 5000
\endif

BEGIN;
SELECT setseed(0.36);

-- 38 provinsi: kode, nama, titik tengah kira-kira, sebaran (derajat)
CREATE TEMP TABLE uji_provinsi (id int, name text, lat float8, lng float8, sebaran float8) ON COMMIT DROP;
INSERT INTO uji_provinsi VALUES
  (11,'Aceh',4.70,96.75,1.0),(12,'Sumatera Utara',2.20,99.05,1.0),(13,'Sumatera Barat',-0.75,100.55,0.8),
  (14,'Riau',0.50,101.45,1.0),(15,'Jambi',-1.60,103.60,0.8),(16,'Sumatera Selatan',-3.30,104.00,1.0),
  (17,'Bengkulu',-3.80,102.25,0.5),(18,'Lampung',-4.85,105.05,0.7),(19,'Kepulauan Bangka Belitung',-2.70,106.45,0.5),
  (21,'Kepulauan Riau',1.00,104.45,0.4),(31,'DKI Jakarta',-6.20,106.84,0.08),(32,'Jawa Barat',-6.90,107.60,0.7),
  (33,'Jawa Tengah',-7.15,110.15,0.7),(34,'Daerah Istimewa Yogyakarta',-7.88,110.40,0.2),(35,'Jawa Timur',-7.55,112.25,0.9),
  (36,'Banten',-6.40,106.10,0.35),(51,'Bali',-8.40,115.20,0.3),(52,'Nusa Tenggara Barat',-8.65,117.35,0.8),
  (53,'Nusa Tenggara Timur',-8.65,121.10,1.2),(61,'Kalimantan Barat',-0.25,111.45,1.2),(62,'Kalimantan Tengah',-1.65,113.40,1.2),
  (63,'Kalimantan Selatan',-3.10,115.30,0.6),(64,'Kalimantan Timur',0.55,116.40,1.2),(65,'Kalimantan Utara',3.05,116.05,0.7),
  (71,'Sulawesi Utara',1.25,124.85,0.5),(72,'Sulawesi Tengah',-1.40,121.45,1.0),(73,'Sulawesi Selatan',-3.65,119.95,0.9),
  (74,'Sulawesi Tenggara',-4.15,122.15,0.7),(75,'Gorontalo',0.70,122.45,0.4),(76,'Sulawesi Barat',-2.85,119.25,0.5),
  (81,'Maluku',-3.25,130.15,1.0),(82,'Maluku Utara',1.55,127.80,0.8),(91,'Papua',-2.55,140.30,1.0),
  (92,'Papua Barat',-1.35,133.15,0.9),(93,'Papua Selatan',-7.00,139.50,1.0),(94,'Papua Tengah',-3.90,136.30,1.0),
  (95,'Papua Pegunungan',-4.10,138.90,0.8),(96,'Papua Barat Daya',-1.05,131.60,0.6);

INSERT INTO provinces (id, name) SELECT id, name FROM uji_provinsi ON CONFLICT DO NOTHING;

-- 1 kabupaten uji per provinsi, kodenya xx99 biar ga bentrok
INSERT INTO regencies (id, province_id, name)
SELECT p.id * 100 + 99, p.id, '[UJI] Wilayah Uji ' || p.name
FROM provinces p JOIN uji_provinsi u ON u.id = p.id
ON CONFLICT DO NOTHING;

INSERT INTO categories (name, slug) VALUES
  ('Alam','alam'),('Budaya','budaya'),('Sejarah','sejarah'),('Kuliner','kuliner'),
  ('Buatan','buatan'),('Desa Wisata','desa-wisata'),('Religi','religi')
ON CONFLICT DO NOTHING;

-- titik Tugu Yogyakarta
CREATE TEMP TABLE uji_pusat ON COMMIT DROP AS SELECT -7.78278::float8 AS lat, 110.36708::float8 AS lng;

-- provinsi yang ada di database + nomor urut
CREATE TEMP TABLE uji_prov_ada ON COMMIT DROP AS
SELECT u.*, row_number() OVER (ORDER BY u.id)::int AS rn
FROM uji_provinsi u JOIN provinces p ON p.id = u.id;

CREATE TEMP TABLE uji_kategori ON COMMIT DROP AS
SELECT array_agg(id ORDER BY id) AS ids FROM categories;

-- destinasi: tiap ke-7 di sekitar Tugu, sisanya dibagi ke 38 provinsi
INSERT INTO destinations (name, slug, province_id, regency_id, category_id, coordinates, address,
                          status, rating_avg, review_count)
SELECT
  (ARRAY['Pantai','Air Terjun','Museum','Candi','Taman','Desa Wisata','Bukit','Danau','Pasar','Masjid'])[1 + g % 10]
    || ' Uji ' || g,
  'uji-destinasi-' || g,
  u.id,
  u.id * 100 + 99,
  k.ids[1 + g % array_length(k.ids, 1)],
  ST_SetSRID(ST_MakePoint(
    CASE WHEN g % 7 = 0 THEN pu.lng + (random() - 0.5) * 0.18 ELSE u.lng + (random() - 0.5) * 2 * u.sebaran END,
    CASE WHEN g % 7 = 0 THEN pu.lat + (random() - 0.5) * 0.18 ELSE u.lat + (random() - 0.5) * 2 * u.sebaran END
  ), 4326),
  '[UJI] data sintetis',
  (CASE WHEN acak.r < 0.80 THEN 'approved' WHEN acak.r < 0.90 THEN 'pending'
        WHEN acak.r < 0.95 THEN 'draft' ELSE 'rejected' END)::destination_status,
  round((3 + random() * 2)::numeric, 2),
  floor(power(random(), 3) * 5000)::int
FROM generate_series(1, :jumlah) g
CROSS JOIN uji_pusat pu
CROSS JOIN uji_kategori k
CROSS JOIN LATERAL (SELECT random() + 0 * g AS r) acak
JOIN uji_prov_ada u ON u.rn = CASE
  WHEN g % 7 = 0 AND EXISTS (SELECT 1 FROM uji_prov_ada WHERE id = 34) THEN (SELECT rn FROM uji_prov_ada WHERE id = 34)
  ELSE 1 + g % (SELECT count(*)::int FROM uji_prov_ada) END
ON CONFLICT (slug) DO NOTHING;

-- skor rekomendasi buat kira-kira 70% destinasi
INSERT INTO destination_rekomendasi (destination_id, skor, model_version, bagian_data)
SELECT d.id, round(random()::numeric, 3), 'uji-data-besar', NULL
FROM destinations d
WHERE d.slug LIKE 'uji-destinasi-%' AND random() < 0.7
ON CONFLICT (destination_id) DO NOTHING;

-- mitra dan paket
INSERT INTO users (id, role, name, email, password_hash, kyc_status)
VALUES ('aaaaaaaa-0000-4000-8000-000000000036', 'partner', '[UJI] Mitra Uji', 'uji36@nusantarago.test', 'uji-hash', 'verified')
ON CONFLICT DO NOTHING;
INSERT INTO partners (id, user_id, business_name, partner_type, bank_account_info, is_verified)
VALUES ('bbbbbbbb-0000-4000-8000-000000000036', 'aaaaaaaa-0000-4000-8000-000000000036',
        '[UJI] Mitra Uji', 'tour_agent', '{"bank_name":"UJI"}'::jsonb, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO tour_packages (id, partner_id, title, package_type, duration_days, min_pax, max_pax, base_price)
SELECT md5('uji-paket-' || g)::uuid, 'bbbbbbbb-0000-4000-8000-000000000036',
       '[UJI] Paket Uji ' || g,
       (ARRAY['open_trip','private_trip'])[1 + g % 2],
       1 + g % 3, 1 + g % 2, 6 + g % 15,
       (100000 + floor(random() * 40) * 50000)::numeric
FROM generate_series(1, greatest(:jumlah / 10, 1)) g
ON CONFLICT (id) DO NOTHING;

INSERT INTO package_items (package_id, item_type, destination_id, day_number, sort_order)
SELECT p.id, 'destination', d.ids[1 + floor(random() * array_length(d.ids, 1))::int], k, 1
FROM tour_packages p
CROSS JOIN generate_series(1, 3) k
CROSS JOIN (SELECT array_agg(id) AS ids FROM destinations
            WHERE slug LIKE 'uji-destinasi-%' AND status = 'approved') d
WHERE p.title LIKE '[UJI] Paket Uji %'
  AND k <= 1 + abs(hashtext(p.id::text)) % 3
  AND NOT EXISTS (SELECT 1 FROM package_items pi WHERE pi.package_id = p.id);

-- penginapan + kamar
INSERT INTO accommodations (name, accommodation_type, address, latitude, longitude, description)
SELECT '[UJI] Penginapan ' || g,
       (ARRAY['Hotel','Homestay','Guest House','Villa','Resort'])[1 + g % 5],
       '[UJI] Alamat penginapan ' || g,
       round((CASE WHEN g % 5 < 2 THEN pu.lat + (random() - 0.5) * 0.18 ELSE u.lat + (random() - 0.5) * 2 * u.sebaran END)::numeric, 7),
       round((CASE WHEN g % 5 < 2 THEN pu.lng + (random() - 0.5) * 0.18 ELSE u.lng + (random() - 0.5) * 2 * u.sebaran END)::numeric, 7),
       '[UJI] data sintetis'
FROM generate_series(1, greatest(:jumlah / 2, 1)) g
CROSS JOIN uji_pusat pu
JOIN uji_provinsi u ON u.id = (SELECT id FROM uji_provinsi ORDER BY id OFFSET g % 38 LIMIT 1)
ON CONFLICT ON CONSTRAINT uq_accommodation_name_address DO NOTHING;

INSERT INTO accommodation_rooms (accommodation_id, room_type, capacity, total_rooms, available_rooms, base_price)
SELECT a.accommodation_id, 'Tipe ' || k, 1 + k, t.total, floor(random() * (t.total + 1))::int,
       (150000 + floor(random() * 30) * 25000)::numeric
FROM accommodations a
CROSS JOIN generate_series(1, 3) k
CROSS JOIN LATERAL (SELECT 1 + floor(random() * 10)::int + 0 * length(a.name) + 0 * k AS total) t
WHERE a.name LIKE '[UJI] Penginapan %'
  AND k <= 1 + abs(hashtext(a.name)) % 3
ON CONFLICT ON CONSTRAINT uq_accommodation_room_type DO NOTHING;

-- transportasi
INSERT INTO transport_services (service_name, vehicle_type, rental_scheme, capacity, base_price, price_unit,
                                address, latitude, longitude)
SELECT '[UJI] Layanan Transportasi ' || g,
       v.jenis, v.skema, v.kapasitas, (v.harga + floor(random() * 10) * 25000)::numeric, v.satuan,
       '[UJI] Alamat transportasi ' || g,
       round((CASE WHEN g % 5 < 2 THEN pu.lat + (random() - 0.5) * 0.18 ELSE u.lat + (random() - 0.5) * 2 * u.sebaran END)::numeric, 7),
       round((CASE WHEN g % 5 < 2 THEN pu.lng + (random() - 0.5) * 0.18 ELSE u.lng + (random() - 0.5) * 2 * u.sebaran END)::numeric, 7)
FROM generate_series(1, greatest(:jumlah / 4, 1)) g
CROSS JOIN uji_pusat pu
JOIN uji_provinsi u ON u.id = (SELECT id FROM uji_provinsi ORDER BY id OFFSET g % 38 LIMIT 1)
CROSS JOIN LATERAL (
  SELECT * FROM (VALUES
    ('Mobil','with_driver',6,500000,'per_day'), ('Motor','without_driver',2,70000,'per_day'),
    ('Bus','with_driver',30,1500000,'per_trip'), ('Jeep','with_driver',4,350000,'per_trip'),
    ('Minibus','per_route',12,90000,'per_hour')
  ) AS t(jenis, skema, kapasitas, harga, satuan)
  OFFSET g % 5 LIMIT 1
) v
ON CONFLICT DO NOTHING;

COMMIT;

ANALYZE destinations;
ANALYZE destination_rekomendasi;
ANALYZE tour_packages;
ANALYZE package_items;
ANALYZE accommodations;
ANALYZE accommodation_rooms;
ANALYZE transport_services;

\echo 'Jumlah data:'
SELECT 'destinasi (semua)' AS isi, COUNT(*) FROM destinations
UNION ALL SELECT 'destinasi approved', COUNT(*) FROM destinations WHERE status = 'approved'
UNION ALL SELECT 'provinsi berisi destinasi', COUNT(DISTINCT province_id) FROM destinations
UNION ALL SELECT 'destinasi <=5 km dari Tugu', COUNT(*) FROM destinations
          WHERE ST_DWithin(coordinates::geography, ST_SetSRID(ST_MakePoint(110.36708, -7.78278), 4326)::geography, 5000)
UNION ALL SELECT 'skor rekomendasi', COUNT(*) FROM destination_rekomendasi
UNION ALL SELECT 'paket wisata', COUNT(*) FROM tour_packages
UNION ALL SELECT 'item paket (destinasi)', COUNT(*) FROM package_items
UNION ALL SELECT 'penginapan', COUNT(*) FROM accommodations
UNION ALL SELECT 'kamar', COUNT(*) FROM accommodation_rooms
UNION ALL SELECT 'transportasi', COUNT(*) FROM transport_services;
