-- Ensure cell_parameters has one row per cell_id for idempotent pipeline upserts

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_cell_parameters_cell_id'
  ) THEN
    DELETE FROM cell_parameters a
    USING cell_parameters b
    WHERE a.cell_id = b.cell_id
      AND a.id < b.id;

    ALTER TABLE cell_parameters
      ADD CONSTRAINT uq_cell_parameters_cell_id UNIQUE (cell_id);
  END IF;
END $$;
