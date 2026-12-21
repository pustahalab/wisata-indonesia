-- Sprint 5 Squad 4 - verifikasi di database (hasil akhir: "SEMUA PENGUJIAN SQL LULUS").
-- Jalankan setelah 01 dan 02. Seluruh pengujian berjalan dalam satu transaksi lalu di-ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
    owner_a CONSTANT UUID := '11111111-1111-1111-1111-111111111111';
    owner_t CONSTANT UUID := '22222222-2222-2222-2222-222222222222';
    rm UUID; jip UUID; car UUID; res RECORD; n INT; msg TEXT; d0 DATE := CURRENT_DATE + 20;
BEGIN
    SELECT room_id INTO rm FROM accommodation_rooms WHERE room_type = 'Kamar Standard' AND total_rooms = 4 LIMIT 1;
    SELECT transport_id INTO jip FROM transport_services WHERE service_name = 'Jip Wisata Merapi';
    SELECT transport_id INTO car FROM transport_services WHERE service_name = 'Rental Avanza Magelang';

    -- 1. default kalender
    SELECT available, price INTO res FROM fn_room_calendar(rm, d0, d0);
    ASSERT res.available = 4 AND res.price = 300000, 'T1 default kalender';

    -- 2. set stok/harga/tutup
    PERFORM fn_set_room_calendar(owner_a, rm, d0, d0 + 2, '{"total_rooms": 2, "price": 450000}');
    SELECT available, price INTO res FROM fn_room_calendar(rm, d0, d0);
    ASSERT res.available = 2 AND res.price = 450000, 'T2 set stok & harga';
    PERFORM fn_set_room_calendar(owner_a, rm, d0, d0, '{"price": null}');
    SELECT price INTO res FROM fn_room_calendar(rm, d0, d0);
    ASSERT res.price = 300000, 'T2b price null kembali ke harga dasar';

    -- 3. bukan pemilik & tanggal lampau & validasi
    BEGIN PERFORM fn_set_room_calendar(owner_t, rm, d0, d0, '{"closed": true}'); ASSERT FALSE, 'T3 harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'FORBIDDEN%', 'T3 ' || msg; END;
    BEGIN PERFORM fn_set_room_calendar(owner_a, rm, CURRENT_DATE - 1, d0, '{"closed": true}'); ASSERT FALSE, 'T3b harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'PAST_DATE%', 'T3b ' || msg; END;
    BEGIN PERFORM fn_set_room_calendar(owner_a, rm, d0, d0, '{"total_rooms": 5}'); ASSERT FALSE, 'T3c harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'VALIDATION_ERROR%', 'T3c ' || msg; END;
    BEGIN PERFORM fn_set_room_calendar(owner_a, rm, d0, d0, '{}'); ASSERT FALSE, 'T3d harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'VALIDATION_ERROR%', 'T3d ' || msg; END;

    -- 4. reservasi: potong stok, checkout bebas, idempoten, batal
    SELECT * INTO res FROM fn_reserve_room('SQL-B1', rm, d0, d0 + 2, 2);
    ASSERT res.total_price = (300000 + 450000) * 2, 'T4 total harga ' || res.total_price;
    PERFORM fn_reserve_room('SQL-B1', rm, d0, d0 + 2, 2);  -- idempoten
    SELECT booked INTO n FROM fn_room_calendar(rm, d0, d0); ASSERT n = 2, 'T4b booked = 2';
    SELECT booked INTO n FROM fn_room_calendar(rm, d0 + 2, d0 + 2); ASSERT n = 0, 'T4c malam checkout tidak terpotong';
    BEGIN PERFORM fn_reserve_room('SQL-B2', rm, d0, d0 + 1, 1); ASSERT FALSE, 'T4d harus penuh';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NOT_AVAILABLE%', 'T4d ' || msg; END;
    BEGIN PERFORM fn_reserve_room('SQL-B1', rm, d0 + 5, d0 + 6, 1); ASSERT FALSE, 'T4e harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'BOOKING_REF_USED%', 'T4e ' || msg; END;

    -- 5. tidak bisa tutup / kurangi di bawah terpesan
    BEGIN PERFORM fn_set_room_calendar(owner_a, rm, d0, d0 + 3, '{"closed": true}'); ASSERT FALSE, 'T5 harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'HAS_BOOKINGS%', 'T5 ' || msg; END;
    BEGIN PERFORM fn_set_room_calendar(owner_a, rm, d0, d0, '{"total_rooms": 1}'); ASSERT FALSE, 'T5b harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'BELOW_BOOKED%', 'T5b ' || msg; END;
    SELECT is_closed INTO res FROM fn_room_calendar(rm, d0 + 3, d0 + 3); ASSERT res.is_closed = FALSE, 'T5c atomik: tanggal bebas tidak ikut tertutup';

    PERFORM fn_cancel_room('SQL-B1'); PERFORM fn_cancel_room('SQL-B1');
    SELECT booked INTO n FROM fn_room_calendar(rm, d0, d0); ASSERT n = 0, 'T6 batal mengembalikan stok (dan batal ganda aman)';

    -- 7. tutup tanggal => tidak bisa dipesan
    PERFORM fn_set_room_calendar(owner_a, rm, d0 + 1, d0 + 1, '{"closed": true}');
    BEGIN PERFORM fn_reserve_room('SQL-B3', rm, d0, d0 + 2, 1); ASSERT FALSE, 'T7 harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NOT_AVAILABLE%', 'T7 ' || msg; END;
    SELECT booked INTO n FROM fn_room_calendar(rm, d0, d0); ASSERT n = 0, 'T7b reservasi gagal atomik';

    -- 8. pencarian penginapan
    SELECT COUNT(*) INTO n FROM fn_search_rooms(d0 + 3, d0 + 4, 5, TRUE) WHERE accommodation_name = 'Homestay Desa Wisata Candirejo';
    ASSERT n = 2, 'T8 homestay lokal muncul (2 tipe kamar)';
    SELECT rooms_needed INTO n FROM fn_search_rooms(d0 + 3, d0 + 4, 5, TRUE) WHERE room_type = 'Kamar Standard';
    ASSERT n = 3, 'T8b ceil(5/2) = 3 kamar';
    SELECT COUNT(*) INTO n FROM fn_search_rooms(d0 + 3, d0 + 4, 2, TRUE) WHERE accommodation_name = 'Hotel Nusantara';
    ASSERT n = 0, 'T8c filter lokal';

    -- 9. transportasi
    SELECT * INTO res FROM fn_reserve_transport('SQL-T1', car, d0, d0 + 1, 1);
    ASSERT res.total_price = 1000000, 'T9 2 hari x 500rb';
    SELECT * INTO res FROM fn_reserve_transport('SQL-T2', jip, d0, NULL, 1, 2);
    ASSERT res.total_price = 1200000, 'T9b 2 trip x 600rb';
    BEGIN PERFORM fn_reserve_transport('SQL-T3', car, d0, d0, 2); ASSERT FALSE, 'T9c harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'NOT_AVAILABLE%', 'T9c ' || msg; END;
    SELECT COUNT(*) INTO n FROM fn_search_transport(d0, d0, 6, 'mobil') WHERE service_name = 'Rental Avanza Magelang'; ASSERT n = 1, 'T9d cari mobil';
    PERFORM fn_set_transport_calendar(owner_t, car, d0 + 7, d0 + 7, '{"closed": true}');
    SELECT COUNT(*) INTO n FROM fn_search_transport(d0 + 7, d0 + 7, 6, 'mobil') WHERE service_name = 'Rental Avanza Magelang'; ASSERT n = 0, 'T9e armada ditutup tidak muncul';
    BEGIN PERFORM fn_set_transport_calendar(owner_a, car, d0, d0, '{"closed": true}'); ASSERT FALSE, 'T9f harus gagal';
    EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; ASSERT msg LIKE 'FORBIDDEN%', 'T9f ' || msg; END;
    PERFORM fn_cancel_transport('SQL-T1'); PERFORM fn_cancel_transport('SQL-T1'); PERFORM fn_cancel_transport('SQL-T2');
    SELECT booked INTO n FROM fn_transport_calendar(car, d0, d0); ASSERT n = 0, 'T9g batal mengembalikan unit';

    -- 10. constraint database sebagai jaring pengaman terakhir (oversell langsung via tabel)
    BEGIN INSERT INTO room_calendar (room_id, calendar_date, total_rooms, booked_rooms) VALUES (rm, d0 + 30, 1, 2); ASSERT FALSE, 'T10 harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO transport_services (service_name, vehicle_type, rental_scheme, capacity, base_price, price_unit, address, route)
          VALUES ('X', 'Kapal', 'per_route', 5, 1, 'per_day', 'Y', 'A-B'); ASSERT FALSE, 'T10b harus gagal';
    EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
ROLLBACK;
\echo SEMUA PENGUJIAN SQL LULUS
