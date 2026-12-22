-- HANYA UNTUK UJI LOKAL. Tiruan minimal skema Sprint-1 (Squad 3) yang disimpulkan dari query #22/#32.
-- BUKAN skema asli; jangan dipakai di database tim.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE TYPE escrow_status_enum AS ENUM ('held','disbursed','refunded');
CREATE TABLE users (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), role TEXT, name TEXT, email TEXT UNIQUE, password_hash TEXT, point_balance INT DEFAULT 0, updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE partners (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
CREATE TABLE destinations (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), partner_id UUID, managed_by_partner_id UUID, name TEXT, status TEXT, submitted_by_user_id UUID REFERENCES users(id), rating_avg NUMERIC(3,2) DEFAULT 0, review_count INT DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE destination_tickets (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), destination_id UUID REFERENCES destinations(id), ticket_name TEXT, visitor_type TEXT, day_type TEXT, price NUMERIC, daily_quota INT);
CREATE TABLE bookings (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), booking_code TEXT, user_id UUID REFERENCES users(id), total_amount NUMERIC, status TEXT, expires_at TIMESTAMPTZ);
CREATE TABLE booking_items (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), booking_id UUID REFERENCES bookings(id), item_type TEXT, item_reference_id UUID, visit_date DATE, quantity INT, price_per_unit NUMERIC, subtotal NUMERIC);
CREATE TABLE escrow_ledgers (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), booking_id UUID, partner_id UUID, status escrow_status_enum, amount NUMERIC, platform_fee NUMERIC, net_amount NUMERIC, disbursed_at TIMESTAMPTZ);
INSERT INTO destinations (name,status,submitted_by_user_id) VALUES ('Pantai Uji','approved',NULL);
INSERT INTO users (id,role,name,email) VALUES ('5eed0001-0000-4000-8000-000000000009','tourist','Kontributor Uji','k@example.test');
INSERT INTO destinations (id,name,status,submitted_by_user_id,created_at) VALUES
 ('5eed0009-0000-4000-8000-000000000001','Bukit Disetujui','approved','5eed0001-0000-4000-8000-000000000009',now()+interval '1 min'),
 ('5eed0009-0000-4000-8000-000000000002','Bukit Pending','pending','5eed0001-0000-4000-8000-000000000009',now()+interval '1 min');
