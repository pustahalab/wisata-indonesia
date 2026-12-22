-- Issue #32 — review terverifikasi & gamifikasi poin.
-- Jalankan setelah skema Squad-3 Sprint-1 dan migration Issue #22 (002) yang membuat ticket_scan_events.
-- Migration ini hanya menyimpan data ulasan dan riwayat poin; penulis scan_events (scanner Squad 5) tetap dibutuhkan.
-- Eksekusi: psql -v ON_ERROR_STOP=1 -f migrations/004_issue32_reviews_points.sql

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.uuid_generate_v4()') IS NULL THEN
    RAISE EXCEPTION 'ISSUE32_PREREQUISITE: public.uuid_generate_v4() is unavailable';
  END IF;
  IF to_regclass('public.users') IS NULL
     OR to_regclass('public.destinations') IS NULL
     OR to_regclass('public.bookings') IS NULL
     OR to_regclass('public.booking_items') IS NULL
     OR to_regclass('public.ticket_scan_events') IS NULL THEN
    RAISE EXCEPTION 'ISSUE32_PREREQUISITE: Sprint-1 schema dan migration 002 (ticket_scan_events) harus diterapkan lebih dulu';
  END IF;
END $$;

-- Satu ulasan per tiket yang dipindai (booking_item), per pengguna.
CREATE TABLE IF NOT EXISTS public.destination_reviews (
  id UUID PRIMARY KEY DEFAULT public.uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  destination_id UUID NOT NULL REFERENCES public.destinations(id) ON DELETE RESTRICT,
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  booking_item_id UUID NOT NULL REFERENCES public.booking_items(id) ON DELETE RESTRICT,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL CHECK (char_length(btrim(comment)) BETWEEN 10 AND 1000),
  status VARCHAR(10) NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
  moderated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  moderated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT issue32_review_one_per_visit UNIQUE (user_id, booking_item_id)
);
CREATE INDEX IF NOT EXISTS issue32_review_destination_idx
  ON public.destination_reviews (destination_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS issue32_review_status_idx
  ON public.destination_reviews (status, created_at DESC);

-- Riwayat poin. UNIQUE(reason, ref_id) membuat pemberian poin untuk kejadian yang sama tidak bisa ganda.
CREATE TABLE IF NOT EXISTS public.point_transactions (
  id UUID PRIMARY KEY DEFAULT public.uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  points INTEGER NOT NULL CHECK (points <> 0),
  reason VARCHAR(30) NOT NULL CHECK (reason IN ('review_posted', 'destination_approved', 'adjustment')),
  description TEXT NOT NULL,
  ref_type VARCHAR(30) NOT NULL,
  ref_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT issue32_point_event_unique UNIQUE (reason, ref_id)
);
CREATE INDEX IF NOT EXISTS issue32_point_user_time_idx
  ON public.point_transactions (user_id, created_at DESC);

COMMIT;
