-- Sprint 5 - verifikasi kalkulator rute di database (hasil akhir: "SEMUA PENGUJIAN RUTE LULUS").
-- Jalankan setelah 01, 02, 05, 06. Seluruh pengujian berjalan dalam satu transaksi lalu di-ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
    owner_t CONSTANT UUID := '22222222-2222-2222-2222-222222222222';
    cgk UUID; tomok UUID; prp UUID; cdj UUID; dtb UUID; yia UUID;
    boat UUID; car UUID; jip UUID;
    r RECORD; modes TEXT; msg TEXT; d DATE := CURRENT_DATE + 30; km DOUBLE PRECISION; n INT;
BEGIN
    SELECT node_id INTO cgk   FROM route_nodes WHERE name = 'Bandara Soekarno-Hatta (CGK)';
    SELECT node_id INTO tomok FROM route_nodes WHERE name = 'Tomok, Samosir';
    SELECT node_id INTO prp   FROM route_nodes WHERE name = 'Pelabuhan Ajibata, Parapat';
    SELECT node_id INTO cdj   FROM route_nodes WHERE name = 'Desa Wisata Candirejo';
    SELECT node_id INTO dtb   FROM route_nodes WHERE name = 'Bandara Silangit (DTB)';
    SELECT node_id INTO yia   FROM route_nodes WHERE name = 'Bandara YIA (Kulon Progo)';
    SELECT transport_id INTO boat FROM transport_services WHERE service_name = 'Speedboat Parapat';
    SELECT transport_id INTO car  FROM transport_services WHERE service_name = 'Rental Avanza Magelang';
    SELECT transport_id INTO jip  FROM transport_services WHERE service_name = 'Jip Wisata Merapi';

    -- R1. haversine: jarak garis lurus Jakarta (CGK) - Silangit sekitar 1.262 km
    km := fn_haversine_km(-6.1256, 106.6559, 2.2596, 98.9919);
    ASSERT km BETWEEN 1255 AND 1270, 'R1 haversine ' || km;

    -- R2. tercepat 4 pax: (150+90)+(90+10)+(30+30) = 400 menit; 4x1.450.000 + 1 mobil 450.000 + speedboat 800.000
    SELECT string_agg(mode, ' > ' ORDER BY leg_no) INTO modes FROM fn_estimate_route(cgk, tomok, 4, 'fastest');
    ASSERT modes = 'pesawat > mobil > kapal', 'R2 moda ' || modes;
    SELECT max(total_duration_min) AS dur, max(total_cost) AS cost, count(*) AS legs INTO r FROM fn_estimate_route(cgk, tomok, 4, 'fastest');
    ASSERT r.dur = 400 AND r.cost = 7050000 AND r.legs = 3, 'R2 total ' || r.dur || '/' || r.cost;

    -- R3. termurah: pesawat > bus > kapal (580 menit, Rp5.640.000)
    SELECT string_agg(mode, ' > ' ORDER BY leg_no) INTO modes FROM fn_estimate_route(cgk, tomok, 4, 'cheapest');
    ASSERT modes = 'pesawat > bus > kapal', 'R3 moda ' || modes;
    SELECT max(total_duration_min) AS dur, max(total_cost) AS cost INTO r FROM fn_estimate_route(cgk, tomok, 4, 'cheapest');
    ASSERT r.dur = 580 AND r.cost = 5640000, 'R3 total ' || r.dur || '/' || r.cost;

    -- R4. jumlah unit mengikuti kapasitas: carter Silangit-Parapat berkapasitas 6 (5 pax = 1 unit, 7 pax = 2 unit); speedboat 12 (13 pax = 2 unit)
    SELECT units, cost INTO r FROM fn_estimate_route(cgk, prp, 5, 'fastest', 3, NULL, ARRAY['pesawat','mobil']) WHERE mode = 'mobil';
    ASSERT r.units = 1 AND r.cost = 450000, 'R4 5 pax';
    SELECT units, cost INTO r FROM fn_estimate_route(cgk, prp, 7, 'fastest', 3, NULL, ARRAY['pesawat','mobil']) WHERE mode = 'mobil';
    ASSERT r.units = 2 AND r.cost = 900000, 'R4b 7 pax';
    SELECT units, cost INTO r FROM fn_estimate_route(prp, tomok, 13) WHERE mode = 'kapal';
    ASSERT r.units = 2 AND r.cost = 1600000, 'R4c 13 pax';

    -- R5. batas transit dan filter moda
    BEGIN PERFORM * FROM fn_estimate_route(cgk, tomok, 1, 'fastest', 1); ASSERT FALSE, 'R5 harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NO_ROUTE%', 'R5 ' || msg; END;
    BEGIN PERFORM * FROM fn_estimate_route(cgk, tomok, 1, 'fastest', 3, NULL, ARRAY['pesawat','kapal']); ASSERT FALSE, 'R5b harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NO_ROUTE%', 'R5b ' || msg; END;

    -- R6. ruas dua arah: Tomok -> CGK ada rutenya
    SELECT count(*) INTO n FROM fn_estimate_route(tomok, cgk, 2);
    ASSERT n = 3, 'R6 dua arah';

    -- R7. kalender armada: harga khusus dipakai, armada ditutup membuat ruas dilewati, armada penuh juga
    PERFORM fn_set_transport_calendar(owner_t, boat, d, d, '{"price": 1000000}');
    SELECT cost INTO r FROM fn_estimate_route(prp, tomok, 2, 'fastest', 3, d);
    ASSERT r.cost = 1000000, 'R7 harga kalender ' || r.cost;
    SELECT cost INTO r FROM fn_estimate_route(prp, tomok, 2, 'fastest', 3, d + 1);
    ASSERT r.cost = 800000, 'R7b harga dasar';
    PERFORM fn_set_transport_calendar(owner_t, boat, d + 2, d + 2, '{"closed": true}');
    BEGIN PERFORM * FROM fn_estimate_route(prp, tomok, 2, 'fastest', 3, d + 2); ASSERT FALSE, 'R7c harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NO_ROUTE%', 'R7c ' || msg; END;
    PERFORM fn_reserve_transport('RT-FULL-1', boat, d + 3, d + 3, 2);
    BEGIN PERFORM * FROM fn_estimate_route(prp, tomok, 2, 'fastest', 3, d + 3); ASSERT FALSE, 'R7d harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NO_ROUTE%', 'R7d ' || msg; END;

    -- R8. armada penuh -> rute beralih ke jip (via kereta); tanpa tanggal tetap lewat YIA
    SELECT string_agg(mode, ' > ' ORDER BY leg_no) INTO modes FROM fn_estimate_route(cgk, cdj, 6, 'fastest');
    ASSERT modes = 'pesawat > mobil', 'R8 default ' || modes;
    PERFORM fn_reserve_transport('RT-FULL-2', car, d + 5, d + 5, 2);
    SELECT string_agg(mode, ' > ' ORDER BY leg_no) INTO modes FROM fn_estimate_route(cgk, cdj, 6, 'fastest', 3, d + 5);
    ASSERT modes = 'bus > kereta > jip', 'R8b alih rute ' || modes;

    -- R9. validasi parameter
    BEGIN PERFORM * FROM fn_estimate_route(cgk, cgk); ASSERT FALSE, 'R9 harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'SAME_LOCATION%', 'R9 ' || msg; END;
    BEGIN PERFORM * FROM fn_estimate_route(cgk, tomok, 0); ASSERT FALSE, 'R9b harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'VALIDATION_ERROR%', 'R9b ' || msg; END;
    BEGIN PERFORM * FROM fn_estimate_route(cgk, tomok, 1, 'terbaik'); ASSERT FALSE, 'R9c harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'VALIDATION_ERROR%', 'R9c ' || msg; END;
    BEGIN PERFORM * FROM fn_estimate_route(cgk, tomok, 1, 'fastest', 7); ASSERT FALSE, 'R9d harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'VALIDATION_ERROR%', 'R9d ' || msg; END;
    BEGIN PERFORM * FROM fn_estimate_route(cgk, tomok, 1, 'fastest', 3, CURRENT_DATE - 1); ASSERT FALSE, 'R9e harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'PAST_DATE%', 'R9e ' || msg; END;
    BEGIN PERFORM * FROM fn_estimate_route(gen_random_uuid(), tomok); ASSERT FALSE, 'R9f harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NOT_FOUND%', 'R9f ' || msg; END;

    -- R10. constraint tabel ruas
    BEGIN INSERT INTO route_segments (from_node, to_node, mode, name) VALUES (cgk, dtb, 'bus', 'tanpa tarif'); ASSERT FALSE, 'R10 harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO route_segments (from_node, to_node, mode, fare_per_pax, fare_per_vehicle, capacity, name) VALUES (cgk, dtb, 'bus', 1, 1, 1, 'dua tarif'); ASSERT FALSE, 'R10b harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO route_segments (from_node, to_node, mode, fare_per_vehicle, name) VALUES (cgk, dtb, 'bus', 100, 'tanpa capacity'); ASSERT FALSE, 'R10c harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO route_segments (from_node, to_node, mode, fare_per_pax, name) VALUES (cgk, cgk, 'bus', 1, 'loop'); ASSERT FALSE, 'R10d harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO route_segments (from_node, to_node, mode, fare_per_pax, name) VALUES (cgk, dtb, 'roket', 1, 'moda asing'); ASSERT FALSE, 'R10e harus gagal';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN INSERT INTO route_segments (from_node, to_node, mode, transport_id, name) VALUES (prp, tomok, 'bus', boat, 'moda tidak cocok'); ASSERT FALSE, 'R10f harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'VALIDATION_ERROR%', 'R10f ' || msg; END;
    BEGIN INSERT INTO route_nodes (name, kind, latitude, longitude) VALUES ('bandara soekarno-hatta (cgk)', 'airport', 0, 0); ASSERT FALSE, 'R10g harus gagal';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN INSERT INTO route_nodes (name, kind, latitude, longitude) VALUES ('Di Bulan', 'bulan', 0, 0); ASSERT FALSE, 'R10h harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO route_nodes (name, kind, latitude, longitude) VALUES ('Kutub', 'village', 91, 0); ASSERT FALSE, 'R10i harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;

    RAISE NOTICE 'SEMUA PENGUJIAN RUTE LULUS';
END $$;
ROLLBACK;
