-- Sprint 4 | Issue #19: Integrasi Relasi Package Items (Destinasi, Penginapan Lokal & Armada)
-- Squad 4 - NusantaraGo
-- Dialek: PostgreSQL + PostGIS (sesuai stack proyek, Sprint 1)

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE destinations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  city VARCHAR(100),
  daily_quota INT NOT NULL DEFAULT 0,  -- kuota tiket harian
  location GEOGRAPHY(Point, 4326)
);

CREATE TABLE lodgings (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  destination_id INT REFERENCES destinations(id),
  price_per_night NUMERIC(12,2) NOT NULL,
  location GEOGRAPHY(Point, 4326)
);

CREATE INDEX idx_destinations_geo ON destinations USING GIST (location);
CREATE INDEX idx_lodgings_geo ON lodgings USING GIST (location);

CREATE TABLE lodging_availability (
  lodging_id INT REFERENCES lodgings(id),
  stay_date DATE NOT NULL,
  rooms_available INT NOT NULL,
  PRIMARY KEY (lodging_id, stay_date)
);

CREATE TABLE fleets (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  vehicle_type VARCHAR(50) NOT NULL,   -- minibus, bus, mobil, dll
  capacity INT NOT NULL
);

CREATE TABLE fleet_availability (
  fleet_id INT REFERENCES fleets(id),
  use_date DATE NOT NULL,
  units_available INT NOT NULL,
  PRIMARY KEY (fleet_id, use_date)
);

CREATE TABLE tour_packages (
  id SERIAL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  duration_days INT NOT NULL,
  max_pax INT NOT NULL,
  price NUMERIC(12,2) NOT NULL,
  trip_type VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (trip_type IN ('open','private'))  -- open trip / private trip
);

-- Tabel relasi utama: 1 paket punya banyak item (destinasi / penginapan / armada)
CREATE TABLE package_items (
  id SERIAL PRIMARY KEY,
  package_id INT NOT NULL REFERENCES tour_packages(id) ON DELETE CASCADE,
  item_type VARCHAR(20) NOT NULL CHECK (item_type IN ('destination','lodging','fleet')),
  destination_id INT REFERENCES destinations(id),
  lodging_id INT REFERENCES lodgings(id),
  fleet_id INT REFERENCES fleets(id),
  day_number INT NOT NULL DEFAULT 1,
  quantity INT NOT NULL DEFAULT 1,
  -- hanya satu FK yang terisi sesuai item_type
  CONSTRAINT chk_one_fk CHECK (
    (item_type = 'destination' AND destination_id IS NOT NULL AND lodging_id IS NULL AND fleet_id IS NULL) OR
    (item_type = 'lodging'     AND lodging_id IS NOT NULL AND destination_id IS NULL AND fleet_id IS NULL) OR
    (item_type = 'fleet'       AND fleet_id IS NOT NULL AND destination_id IS NULL AND lodging_id IS NULL)
  )
);

CREATE INDEX idx_package_items_package ON package_items(package_id);

-- View gabungan untuk melihat isi paket secara terpadu
CREATE VIEW v_package_items_detail AS
SELECT pi.package_id, tp.name AS package_name, pi.day_number, pi.item_type,
       COALESCE(d.name, l.name, f.name) AS item_name, pi.quantity
FROM package_items pi
JOIN tour_packages tp ON tp.id = pi.package_id
LEFT JOIN destinations d ON d.id = pi.destination_id
LEFT JOIN lodgings l ON l.id = pi.lodging_id
LEFT JOIN fleets f ON f.id = pi.fleet_id;

-- Validasi kewajaran rute: penginapan dalam radius 20 km dari destinasi di hari yang sama
-- (memakai ST_DWithin seperti Sprint 2). Contoh untuk paket id = 1:
SELECT d.name AS destinasi, l.name AS penginapan,
       ST_Distance(d.location, l.location) / 1000 AS jarak_km
FROM package_items pd
JOIN destinations d ON d.id = pd.destination_id
JOIN package_items pl ON pl.package_id = pd.package_id AND pl.item_type = 'lodging'
JOIN lodgings l ON l.id = pl.lodging_id
WHERE pd.package_id = 1
  AND pd.item_type = 'destination'
  AND ST_DWithin(d.location, l.location, 20000);
