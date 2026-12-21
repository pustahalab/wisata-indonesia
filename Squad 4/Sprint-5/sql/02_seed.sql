-- Sprint 5 Squad 4 - data contoh (idempoten). Tanggal relatif terhadap hari ini.
-- Pemilik memakai UUID tetap agar mudah diuji:
--   homestay : 11111111-1111-1111-1111-111111111111
--   transport: 22222222-2222-2222-2222-222222222222

INSERT INTO accommodations (name, accommodation_type, address, latitude, longitude, description, owner_partner_id, local_owned)
VALUES ('Homestay Desa Wisata Candirejo', 'Homestay', 'Candirejo, Borobudur, Magelang', -7.6200000, 110.2300000,
        'Homestay milik warga desa wisata.', '11111111-1111-1111-1111-111111111111', TRUE)
ON CONFLICT ON CONSTRAINT uq_accommodation_name_address DO NOTHING;

INSERT INTO accommodation_rooms (accommodation_id, room_type, capacity, total_rooms, available_rooms, base_price)
SELECT accommodation_id, v.room_type, v.capacity, v.total_rooms, v.total_rooms, v.base_price
FROM accommodations a
CROSS JOIN (VALUES ('Kamar Standard', 2, 4, 300000), ('Kamar Keluarga', 4, 2, 550000)) AS v(room_type, capacity, total_rooms, base_price)
WHERE a.name = 'Homestay Desa Wisata Candirejo'
ON CONFLICT ON CONSTRAINT uq_accommodation_room_type DO NOTHING;

-- Hotel non-lokal (untuk menguji filter "hanya penginapan lokal")
UPDATE accommodations SET local_owned = FALSE WHERE name IN ('Hotel Nusantara', 'Villa Puncak Indah');

INSERT INTO transport_services (service_name, vehicle_type, rental_scheme, capacity, base_price, price_unit, address,
                                latitude, longitude, owner_partner_id, units_total, route)
VALUES
 ('Jip Wisata Merapi',   'Jip',   'with_driver', 4,  600000, 'per_trip', 'Kaliurang, Sleman', -7.6000000, 110.4200000, '22222222-2222-2222-2222-222222222222', 3, NULL),
 ('Speedboat Parapat',   'Kapal', 'per_route',   12, 800000, 'per_trip', 'Dermaga Parapat',    2.6600000,  98.9300000, '22222222-2222-2222-2222-222222222222', 2, 'Parapat - Tomok (Samosir)'),
 ('Rental Avanza Magelang','Mobil','with_driver', 6,  500000, 'per_day',  'Mungkid, Magelang',  -7.5800000, 110.2200000, '22222222-2222-2222-2222-222222222222', 2, NULL)
ON CONFLICT ON CONSTRAINT uq_transport_service_address DO NOTHING;

-- Contoh kalender: tarif liburan akhir pekan lebih mahal & satu tanggal ditutup
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT room_id FROM accommodation_rooms
              WHERE room_type = 'Kamar Standard'
                AND accommodation_id = (SELECT accommodation_id FROM accommodations WHERE name = 'Homestay Desa Wisata Candirejo')
    LOOP
        PERFORM fn_set_room_calendar('11111111-1111-1111-1111-111111111111', r.room_id, CURRENT_DATE + 5, CURRENT_DATE + 6, '{"price": 400000}'::jsonb);
    END LOOP;
END $$;
