-- Sprint 5 - data contoh jaringan rute (idempoten). Dijalankan setelah 02_seed.sql dan 05_route_calculator.sql.
-- Jaringan sama dengan src/demo.js: Jakarta -> Samosir (Danau Toba) dan Jakarta -> Desa Wisata Candirejo.
-- Ruas dengan transport_id memakai armada dari 02_seed.sql (harga & stok mengikuti kalender armada).

INSERT INTO route_nodes (name, kind, latitude, longitude) VALUES
 ('Bandara Soekarno-Hatta (CGK)', 'airport',     -6.1256, 106.6559),
 ('Bandara Silangit (DTB)',       'airport',      2.2596,  98.9919),
 ('Bandara Kualanamu (KNO)',      'airport',      3.6422,  98.8853),
 ('Pelabuhan Ajibata, Parapat',   'port',         2.6697,  98.9386),
 ('Tomok, Samosir',               'village',      2.6600,  98.8650),
 ('Bandara YIA (Kulon Progo)',    'airport',     -7.9006, 110.0572),
 ('Stasiun Gambir, Jakarta',      'station',     -6.1767, 106.8306),
 ('Stasiun Tugu, Yogyakarta',     'station',     -7.7892, 110.3633),
 ('Desa Wisata Candirejo',        'destination', -7.6200, 110.2300)
ON CONFLICT (lower(name)) DO NOTHING;

WITH n AS (SELECT name, node_id FROM route_nodes),
     t AS (SELECT service_name, transport_id FROM transport_services),
     seg(from_name, to_name, mode, name, duration_min, distance_km, fare_per_pax, fare_per_vehicle, capacity, svc) AS (VALUES
 ('Bandara Soekarno-Hatta (CGK)', 'Bandara Silangit (DTB)',     'pesawat', 'Penerbangan CGK - Silangit',          150, NULL::numeric, 1450000::numeric, NULL::numeric, NULL::int, NULL::text),
 ('Bandara Soekarno-Hatta (CGK)', 'Bandara Kualanamu (KNO)',    'pesawat', 'Penerbangan CGK - Kualanamu',         140, NULL, 1100000, NULL, NULL, NULL),
 ('Bandara Silangit (DTB)',       'Pelabuhan Ajibata, Parapat', 'mobil',   'Silangit - Parapat (mobil carter)',    90,   55, NULL,    450000, 6,    NULL),
 ('Bandara Kualanamu (KNO)',      'Pelabuhan Ajibata, Parapat', 'bus',     'Kualanamu - Parapat (travel)',        270, NULL,  110000, NULL, NULL, NULL),
 ('Pelabuhan Ajibata, Parapat',   'Tomok, Samosir',             'kapal',   'Parapat - Tomok (speedboat)',          30, NULL, NULL,    NULL, NULL, 'Speedboat Parapat'),
 ('Bandara Soekarno-Hatta (CGK)', 'Bandara YIA (Kulon Progo)',  'pesawat', 'Penerbangan CGK - YIA',                95, NULL,  950000, NULL, NULL, NULL),
 ('Stasiun Gambir, Jakarta',      'Stasiun Tugu, Yogyakarta',   'kereta',  'Kereta Gambir - Tugu',                450, NULL,  450000, NULL, NULL, NULL),
 ('Bandara Soekarno-Hatta (CGK)', 'Stasiun Gambir, Jakarta',    'bus',     'Damri CGK - Gambir',                   60, NULL,   40000, NULL, NULL, NULL),
 ('Bandara YIA (Kulon Progo)',    'Desa Wisata Candirejo',      'mobil',   'YIA - Candirejo (rental Avanza)',     105, NULL, NULL,    NULL, NULL, 'Rental Avanza Magelang'),
 ('Stasiun Tugu, Yogyakarta',     'Desa Wisata Candirejo',      'mobil',   'Tugu - Candirejo (rental Avanza)',     80, NULL, NULL,    NULL, NULL, 'Rental Avanza Magelang'),
 ('Stasiun Tugu, Yogyakarta',     'Desa Wisata Candirejo',      'jip',     'Tugu - Candirejo (jip wisata)',       110, NULL, NULL,    NULL, NULL, 'Jip Wisata Merapi'))
INSERT INTO route_segments (from_node, to_node, mode, name, duration_min, distance_km, fare_per_pax, fare_per_vehicle, capacity, transport_id)
SELECT nf.node_id, nt.node_id, s.mode, s.name, s.duration_min, s.distance_km, s.fare_per_pax, s.fare_per_vehicle, s.capacity, t.transport_id
FROM seg s
JOIN n nf ON nf.name = s.from_name
JOIN n nt ON nt.name = s.to_name
LEFT JOIN t ON t.service_name = s.svc
ON CONFLICT ON CONSTRAINT uq_route_segment DO NOTHING;
