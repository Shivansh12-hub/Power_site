-- Non-destructive migration: add local ~10km x 10km mean population density
-- specifically for Nuclear siting density checks alongside the 50km-cell mean.

ALTER TABLE cell_parameters
  ADD COLUMN IF NOT EXISTS population_density_local_10km DOUBLE PRECISION;
