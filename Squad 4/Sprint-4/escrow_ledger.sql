-- Sprint 4 | Pencatatan Buku Besar Escrow (double-entry) untuk pemesanan paket
-- Melengkapi schema_package_items.sql (butuh tabel tour_packages)

CREATE TABLE bookings (
  id SERIAL PRIMARY KEY,
  package_id INT NOT NULL REFERENCES tour_packages(id),
  trip_type VARCHAR(10) NOT NULL CHECK (trip_type IN ('open','private')),
  start_date DATE NOT NULL,
  pax INT NOT NULL CHECK (pax > 0),
  total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment','paid','completed','cancelled','refunded')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  booking_id INT NOT NULL REFERENCES bookings(id),
  gateway VARCHAR(10) NOT NULL CHECK (gateway IN ('midtrans','xendit')),
  gateway_ref VARCHAR(100) NOT NULL UNIQUE,   -- order_id / external_id (mencegah webhook ganda)
  amount NUMERIC(14,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed','expired','refunded')),
  paid_at TIMESTAMP
);

-- Buku besar: setiap transaksi = pasangan debit & kredit dengan nilai sama
CREATE TABLE escrow_ledger (
  id BIGSERIAL PRIMARY KEY,
  booking_id INT NOT NULL REFERENCES bookings(id),
  txn_id UUID NOT NULL,                        -- mengelompokkan sisi debit & kredit
  account VARCHAR(30) NOT NULL
    CHECK (account IN ('escrow_cash','escrow_payable','partner_payable','platform_revenue')),
  debit  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  description TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CHECK (debit = 0 OR credit = 0)
);

CREATE INDEX idx_ledger_booking ON escrow_ledger(booking_id);

-- Audit: tiap txn harus seimbang (total debit = total kredit). Hasil harus KOSONG.
CREATE VIEW v_ledger_unbalanced AS
SELECT txn_id, SUM(debit) AS total_debit, SUM(credit) AS total_credit
FROM escrow_ledger GROUP BY txn_id
HAVING SUM(debit) <> SUM(credit);

-- Saldo dana tertahan (escrow) per booking
CREATE VIEW v_escrow_balance AS
SELECT booking_id, SUM(credit) - SUM(debit) AS held_amount
FROM escrow_ledger WHERE account = 'escrow_payable'
GROUP BY booking_id;
