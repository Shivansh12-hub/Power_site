-- Ensure plant_scores has one row per (cell_id, plant_type) for idempotent upserts

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_plant_scores_cell_plant'
  ) THEN
    DELETE FROM plant_scores a
    USING plant_scores b
    WHERE a.cell_id = b.cell_id
      AND a.plant_type = b.plant_type
      AND a.id < b.id;

    ALTER TABLE plant_scores
      ADD CONSTRAINT uq_plant_scores_cell_plant UNIQUE (cell_id, plant_type);
  END IF;
END $$;
