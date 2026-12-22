-- Squad 2 / Issue #27. Run in the same schema as the canonical UUID catalog.
CREATE TABLE transport_inventory_daily (
  transport_id UUID NOT NULL REFERENCES transport_services(id) ON DELETE RESTRICT,
  service_date DATE NOT NULL,
  total_units INTEGER NOT NULL CHECK (total_units >= 0),
  is_active BOOLEAN NOT NULL,
  updated_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (transport_id, service_date)
);

COMMENT ON COLUMN transport_inventory_daily.total_units IS
  'Gross physical units allocated to this service and date before bookings or active holds.';
