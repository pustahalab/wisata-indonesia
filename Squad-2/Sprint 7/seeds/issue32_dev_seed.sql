-- DATA UJI UNTUK DEVELOPMENT SAJA. Jangan dijalankan di produksi.
-- Membuat satu wisatawan, satu admin, satu booking dengan tiket yang sudah dipindai (SUCCESS)
-- di satu destinasi berstatus approved yang SUDAH ADA di database. Aman dijalankan berulang.
-- Eksekusi: psql -v ON_ERROR_STOP=1 -f seeds/issue32_dev_seed.sql
-- Header uji: x-user-id: 5eed0001-0000-4000-8000-000000000001 (wisatawan)
--             x-user-id: 5eed0001-0000-4000-8000-000000000002 + x-user-role: admin

BEGIN;

DO $$
DECLARE
  v_dest UUID;
  v_ticket UUID;
BEGIN
  SELECT id INTO v_dest FROM public.destinations WHERE status = 'approved' ORDER BY created_at LIMIT 1;
  IF v_dest IS NULL THEN
    RAISE EXCEPTION 'ISSUE32_SEED: tidak ada destinasi berstatus approved; buat atau setujui satu destinasi dulu';
  END IF;
  -- Trigger issue22_validate_scan_event (migration 002) mewajibkan item_reference_id menunjuk tiket
  -- milik destinasi yang sama, jadi tiket harus nyata. Dibuat bila destinasi belum punya tiket.
  SELECT id INTO v_ticket FROM public.destination_tickets WHERE destination_id = v_dest ORDER BY id LIMIT 1;
  IF v_ticket IS NULL THEN
    v_ticket := '5eed0005-0000-4000-8000-000000000001';
    INSERT INTO public.destination_tickets (id, destination_id, ticket_name, visitor_type, day_type, price, daily_quota)
    VALUES (v_ticket, v_dest, 'Tiket Seed Domestik', 'domestic', 'weekday', 50000, 100)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.users (id, role, name, email, password_hash)
  VALUES ('5eed0001-0000-4000-8000-000000000001', 'tourist', 'Dewi Anggraini', 'seed-wisatawan@example.test', 'dev-seed-bukan-hash-asli'),
         ('5eed0001-0000-4000-8000-000000000002', 'admin', 'Admin Seed', 'seed-admin@example.test', 'dev-seed-bukan-hash-asli')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.bookings (id, booking_code, user_id, total_amount, status, expires_at)
  VALUES ('5eed0002-0000-4000-8000-000000000001', 'SEED-I32-0001', '5eed0001-0000-4000-8000-000000000001', 100000, 'confirmed', NOW() + INTERVAL '30 days')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.booking_items (id, booking_id, item_type, item_reference_id, visit_date, quantity, price_per_unit, subtotal)
  VALUES ('5eed0003-0000-4000-8000-000000000001', '5eed0002-0000-4000-8000-000000000001', 'ticket',
          v_ticket, CURRENT_DATE - 1, 2, 50000, 100000)
  ON CONFLICT (id) DO NOTHING;

  -- scanned_at wajib jatuh pada visit_date (UTC); jika tidak, trigger menolak baris ini.
  INSERT INTO public.ticket_scan_events (id, booking_id, booking_item_id, unit_number, destination_id, scanner_id, scan_status, scanner_request_id, scanned_at)
  VALUES ('5eed0004-0000-4000-8000-000000000001', '5eed0002-0000-4000-8000-000000000001', '5eed0003-0000-4000-8000-000000000001', 1, v_dest, 'seed-scanner', 'SUCCESS', 'seed-i32-scan-1', ((CURRENT_DATE - 1)::timestamp + INTERVAL '3 hours') AT TIME ZONE 'UTC'),
         ('5eed0004-0000-4000-8000-000000000002', '5eed0002-0000-4000-8000-000000000001', '5eed0003-0000-4000-8000-000000000001', 2, v_dest, 'seed-scanner', 'SUCCESS', 'seed-i32-scan-2', ((CURRENT_DATE - 1)::timestamp + INTERVAL '3 hours 5 minutes') AT TIME ZONE 'UTC')
  ON CONFLICT (id) DO NOTHING;
END $$;

COMMIT;
