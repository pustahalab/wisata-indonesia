-- dibuat dari scripts/buat-explain.js, jangan diedit manual
-- psql <DATABASE_URL> -f sql/02_explain.sql

\echo '== nearby: Tugu 5 km'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT
  d.id,
  d.name,
  d.slug,
  d.category_id,
  d.address,
  d.rating_avg,
  d.latitude,
  d.longitude,
  ST_Distance(d.coordinates::geography, p.geog) AS distance_m
FROM destinations d
CROSS JOIN (
  SELECT ST_SetSRID(ST_MakePoint(110.36708, -7.78278), 4326)::geography AS geog
) p
WHERE d.status = 'approved'
  AND ST_DWithin(d.coordinates::geography, p.geog, 5000)
  AND (NULL::int IS NULL OR d.category_id = NULL::int)
ORDER BY distance_m ASC, d.id ASC
LIMIT 20;

\echo '== pencarian: tanpa kata kunci'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
WITH kandidat AS (
  SELECT d.id, d.name, d.slug, d.rating_avg, d.review_count, d.latitude, d.longitude,
         r.skor, r.model_version, r.bagian_data,
         CASE WHEN r.skor IS NULL THEN 'BELUM_DINILAI'
              WHEN r.skor >= 0.5::numeric THEN 'PRIORITAS'
              ELSE 'TIDAK_DITONJOLKAN' END AS tingkat,
         COALESCE(pk.jumlah_paket, 0) AS jumlah_paket,
         COALESCE(pk.paket, '[]'::json) AS paket
  FROM destinations d
  LEFT JOIN destination_rekomendasi r ON r.destination_id = d.id
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS jumlah_paket,
           json_agg(json_build_object(
             'package_id',    x.id,
             'title',         x.title,
             'package_type',  x.package_type,
             'duration_days', x.duration_days,
             'min_pax',       x.min_pax,
             'max_pax',       x.max_pax,
             'base_price',    x.base_price::float8,
             'partner_name',  x.business_name
           ) ORDER BY x.base_price, x.title) AS paket
    FROM (
      SELECT DISTINCT tp.id, tp.title, tp.package_type, tp.duration_days,
             tp.min_pax, tp.max_pax, tp.base_price, pa.business_name
      FROM package_items pi
      JOIN tour_packages tp ON tp.id = pi.package_id
      LEFT JOIN partners pa ON pa.id = tp.partner_id
      WHERE pi.destination_id = d.id
        AND pi.item_type = 'destination'
    ) x
  ) pk ON TRUE
  WHERE d.status = 'approved'
    AND (NULL::text IS NULL OR d.name ILIKE '%' || NULL::text || '%')
)
SELECT *, COUNT(*) OVER () AS total
FROM kandidat
WHERE (NOT false::boolean OR jumlah_paket > 0)
ORDER BY CASE tingkat WHEN 'PRIORITAS' THEN 0 WHEN 'BELUM_DINILAI' THEN 1 ELSE 2 END,
         skor DESC NULLS LAST,
         rating_avg DESC NULLS LAST,
         name ASC
LIMIT 20::int OFFSET 0::int;

\echo '== pencarian: q=pantai'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
WITH kandidat AS (
  SELECT d.id, d.name, d.slug, d.rating_avg, d.review_count, d.latitude, d.longitude,
         r.skor, r.model_version, r.bagian_data,
         CASE WHEN r.skor IS NULL THEN 'BELUM_DINILAI'
              WHEN r.skor >= 0.5::numeric THEN 'PRIORITAS'
              ELSE 'TIDAK_DITONJOLKAN' END AS tingkat,
         COALESCE(pk.jumlah_paket, 0) AS jumlah_paket,
         COALESCE(pk.paket, '[]'::json) AS paket
  FROM destinations d
  LEFT JOIN destination_rekomendasi r ON r.destination_id = d.id
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS jumlah_paket,
           json_agg(json_build_object(
             'package_id',    x.id,
             'title',         x.title,
             'package_type',  x.package_type,
             'duration_days', x.duration_days,
             'min_pax',       x.min_pax,
             'max_pax',       x.max_pax,
             'base_price',    x.base_price::float8,
             'partner_name',  x.business_name
           ) ORDER BY x.base_price, x.title) AS paket
    FROM (
      SELECT DISTINCT tp.id, tp.title, tp.package_type, tp.duration_days,
             tp.min_pax, tp.max_pax, tp.base_price, pa.business_name
      FROM package_items pi
      JOIN tour_packages tp ON tp.id = pi.package_id
      LEFT JOIN partners pa ON pa.id = tp.partner_id
      WHERE pi.destination_id = d.id
        AND pi.item_type = 'destination'
    ) x
  ) pk ON TRUE
  WHERE d.status = 'approved'
    AND ('pantai'::text IS NULL OR d.name ILIKE '%' || 'pantai'::text || '%')
)
SELECT *, COUNT(*) OVER () AS total
FROM kandidat
WHERE (NOT false::boolean OR jumlah_paket > 0)
ORDER BY CASE tingkat WHEN 'PRIORITAS' THEN 0 WHEN 'BELUM_DINILAI' THEN 1 ELSE 2 END,
         skor DESC NULLS LAST,
         rating_avg DESC NULLS LAST,
         name ASC
LIMIT 20::int OFFSET 0::int;

\echo '== proximity: cari destinasi'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT id, name, slug, latitude, longitude
FROM destinations
WHERE status = 'approved' AND slug = 'tugu-yogyakarta'::text;

\echo '== proximity: penginapan 5 km'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
WITH origin AS (
  SELECT coordinates::geography AS geog FROM destinations WHERE id = (SELECT id FROM destinations WHERE slug = 'tugu-yogyakarta')::uuid
)
SELECT
  a.accommodation_id,
  a.name,
  a.accommodation_type,
  a.address,
  a.latitude,
  a.longitude,
  ST_Distance(ST_SetSRID(ST_MakePoint(a.longitude::float8, a.latitude::float8), 4326)::geography, o.geog) AS distance_m,
  r.min_price,
  r.rooms_available,
  r.room_types
FROM accommodations a
CROSS JOIN origin o
LEFT JOIN LATERAL (
  SELECT
    MIN(ar.base_price) FILTER (WHERE ar.available_rooms > 0) AS min_price,
    COALESCE(SUM(ar.available_rooms), 0) AS rooms_available,
    COUNT(*) AS room_types
  FROM accommodation_rooms ar
  WHERE ar.accommodation_id = a.accommodation_id
) r ON TRUE
WHERE a.latitude IS NOT NULL
  AND a.longitude IS NOT NULL
  AND ST_DWithin(ST_SetSRID(ST_MakePoint(a.longitude::float8, a.latitude::float8), 4326)::geography, o.geog, 5000::float8)
  AND (NULL::text IS NULL OR lower(a.accommodation_type) = lower(NULL::text))
ORDER BY distance_m ASC, a.accommodation_id ASC
LIMIT 10::int;

\echo '== proximity: transportasi 5 km'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
WITH origin AS (
  SELECT coordinates::geography AS geog FROM destinations WHERE id = (SELECT id FROM destinations WHERE slug = 'tugu-yogyakarta')::uuid
)
SELECT
  t.transport_id,
  t.service_name,
  t.vehicle_type,
  t.rental_scheme,
  t.capacity,
  t.base_price,
  t.price_unit,
  t.address,
  t.latitude,
  t.longitude,
  ST_Distance(ST_SetSRID(ST_MakePoint(t.longitude::float8, t.latitude::float8), 4326)::geography, o.geog) AS distance_m
FROM transport_services t
CROSS JOIN origin o
WHERE t.latitude IS NOT NULL
  AND t.longitude IS NOT NULL
  AND ST_DWithin(ST_SetSRID(ST_MakePoint(t.longitude::float8, t.latitude::float8), 4326)::geography, o.geog, 5000::float8)
  AND (NULL::text IS NULL OR lower(t.vehicle_type) = lower(NULL::text))
ORDER BY distance_m ASC, t.transport_id ASC
LIMIT 10::int;

