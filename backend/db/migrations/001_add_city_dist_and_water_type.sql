-- Non-destructive migration: add major_city_distance_km and water_type to existing cell_parameters

ALTER TABLE cell_parameters
  ADD COLUMN IF NOT EXISTS major_city_distance_km DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS water_type TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_cell_parameters_water_type'
  ) THEN
    ALTER TABLE cell_parameters
      ADD CONSTRAINT chk_cell_parameters_water_type
      CHECK (water_type IS NULL OR water_type IN ('freshwater', 'coastal'));
  END IF;
END $$;
