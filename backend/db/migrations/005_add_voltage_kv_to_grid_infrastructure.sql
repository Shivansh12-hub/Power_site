-- Non-destructive migration: add nullable voltage_kv (kV) to grid_infrastructure for OSM power=line ways

ALTER TABLE grid_infrastructure
  ADD COLUMN IF NOT EXISTS voltage_kv DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_grid_infrastructure_kind_voltage
  ON grid_infrastructure (feature_kind, voltage_kv);
