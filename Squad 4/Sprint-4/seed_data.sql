-- Sprint 4 | Data contoh untuk menguji relasi package_items
INSERT INTO destinations (id, name, city, daily_quota, location) VALUES
 (1, 'Candi Borobudur', 'Magelang', 40,  ST_SetSRID(ST_MakePoint(110.2038, -7.6079), 4326)::geography),
 (2, 'Keraton Yogyakarta', 'Yogyakarta', 100, ST_SetSRID(ST_MakePoint(110.3642, -7.8053), 4326)::geography);

INSERT INTO lodgings (id, name, destination_id, price_per_night, location) VALUES
 (1, 'Homestay Desa Wisata Candirejo', 1, 350000, ST_SetSRID(ST_MakePoint(110.2300, -7.6200), 4326)::geography);

INSERT INTO lodging_availability (lodging_id, stay_date, rooms_available) VALUES
 (1, '2026-12-22', 5), (1, '2026-12-23', 1);

INSERT INTO fleets (id, name, vehicle_type, capacity) VALUES
 (1, 'Minibus Hiace', 'minibus', 12);

INSERT INTO fleet_availability (fleet_id, use_date, units_available) VALUES
 (1, '2026-12-22', 2), (1, '2026-12-23', 2);

INSERT INTO tour_packages (id, name, duration_days, max_pax, price, trip_type) VALUES
 (1, 'Paket Jogja 2 Hari 1 Malam', 2, 10, 1500000, 'open');

INSERT INTO package_items (package_id, item_type, destination_id, lodging_id, fleet_id, day_number, quantity) VALUES
 (1, 'destination', 1,    NULL, NULL, 1, 1),
 (1, 'destination', 2,    NULL, NULL, 2, 1),
 (1, 'lodging',     NULL, 1,    NULL, 1, 3),
 (1, 'fleet',       NULL, NULL, 1,    1, 1),
 (1, 'fleet',       NULL, NULL, 1,    2, 1);

-- Cek hasil relasi terpadu
SELECT * FROM v_package_items_detail WHERE package_id = 1 ORDER BY day_number, item_type;
