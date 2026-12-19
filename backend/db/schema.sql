-- PowerSite Database Schema (PostgreSQL + PostGIS)
-- Matches SPEC.md exactly

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. 50km x 50km grid cells across the Indian subcontinent
CREATE TABLE IF NOT EXISTS grid_cells (
  id SERIAL PRIMARY KEY,
  geom GEOMETRY(Polygon, 4326) NOT NULL,
  centroid GEOMETRY(Point, 4326) NOT NULL,
  region_name TEXT
);

CREATE INDEX IF NOT EXISTS idx_grid_cells_geom ON grid_cells USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_grid_cells_centroid ON grid_cells USING GIST (centroid);

CREATE OR REPLACE FUNCTION set_grid_cell_centroid()
RETURNS TRIGGER AS $$
BEGIN
  NEW.centroid := ST_Centroid(NEW.geom);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_grid_cells_centroid ON grid_cells;
CREATE TRIGGER trg_grid_cells_centroid
BEFORE INSERT OR UPDATE ON grid_cells
FOR EACH ROW
EXECUTE FUNCTION set_grid_cell_centroid();

-- 2. Siting parameters associated with each grid cell
CREATE TABLE IF NOT EXISTS cell_parameters (
  id SERIAL PRIMARY KEY,
  cell_id INTEGER NOT NULL REFERENCES grid_cells(id) ON DELETE CASCADE,
  solar_irradiance DOUBLE PRECISION NOT NULL,
  wind_speed DOUBLE PRECISION NOT NULL,
  elevation DOUBLE PRECISION NOT NULL,
  slope DOUBLE PRECISION NOT NULL,
  water_distance_km DOUBLE PRECISION NOT NULL,
  water_type TEXT CHECK (water_type IS NULL OR water_type IN ('freshwater', 'coastal')),
  population_density DOUBLE PRECISION NOT NULL,
  population_density_local_10km DOUBLE PRECISION,
  major_city_distance_km DOUBLE PRECISION,
  seismic_zone INTEGER NOT NULL CHECK (seismic_zone BETWEEN 1 AND 5),
  land_cover_type TEXT NOT NULL,
  grid_infra_distance_km DOUBLE PRECISION,
  border_distance_km DOUBLE PRECISION,
  last_updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_cell_parameters_cell_id UNIQUE (cell_id)
);

CREATE INDEX IF NOT EXISTS idx_cell_parameters_cell_id ON cell_parameters (cell_id);

-- 3. Computed suitability scores per cell and plant type
CREATE TABLE IF NOT EXISTS plant_scores (
  id SERIAL PRIMARY KEY,
  cell_id INTEGER NOT NULL REFERENCES grid_cells(id) ON DELETE CASCADE,
  plant_type TEXT NOT NULL CHECK (plant_type IN ('solar', 'wind', 'hydro', 'nuclear')),
  score DOUBLE PRECISION NOT NULL CHECK (score >= 0 AND score <= 100),
  score_breakdown JSONB NOT NULL,
  excluded BOOLEAN NOT NULL DEFAULT FALSE,
  exclusion_reason TEXT,
  computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_plant_scores_cell_plant UNIQUE (cell_id, plant_type)
);

CREATE INDEX IF NOT EXISTS idx_plant_scores_cell_id ON plant_scores (cell_id);
CREATE INDEX IF NOT EXISTS idx_plant_scores_plant_type ON plant_scores (plant_type);

-- 4. Reference historical power plants for validation / calibration
CREATE TABLE IF NOT EXISTS historical_plants (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  plant_type TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  capacity_mw DOUBLE PRECISION NOT NULL,
  commissioning_year INTEGER,
  source TEXT NOT NULL
);

-- 5. Local India OpenStreetMap power infrastructure (power=line & power=substation)
CREATE TABLE IF NOT EXISTS grid_infrastructure (
  id SERIAL PRIMARY KEY,
  osm_id TEXT NOT NULL,
  feature_kind TEXT NOT NULL CHECK (feature_kind IN ('power=line', 'power=substation')),
  voltage_kv DOUBLE PRECISION,
  geom GEOMETRY(Geometry, 4326) NOT NULL,
  CONSTRAINT uq_grid_infrastructure_osm_kind UNIQUE (osm_id, feature_kind)
);

CREATE INDEX IF NOT EXISTS idx_grid_infrastructure_geom ON grid_infrastructure USING GIST (geom);
ALTER TABLE grid_infrastructure ADD COLUMN IF NOT EXISTS voltage_kv DOUBLE PRECISION;
CREATE INDEX IF NOT EXISTS idx_grid_infrastructure_kind_voltage
  ON grid_infrastructure (feature_kind, voltage_kv);
