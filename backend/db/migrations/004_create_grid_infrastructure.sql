-- Local India OSM power infrastructure (power=line, power=substation) with GiST spatial index

CREATE TABLE IF NOT EXISTS grid_infrastructure (
  id SERIAL PRIMARY KEY,
  osm_id TEXT NOT NULL,
  feature_kind TEXT NOT NULL CHECK (feature_kind IN ('power=line', 'power=substation')),
  geom GEOMETRY(Geometry, 4326) NOT NULL,
  CONSTRAINT uq_grid_infrastructure_osm_kind UNIQUE (osm_id, feature_kind)
);

CREATE INDEX IF NOT EXISTS idx_grid_infrastructure_geom
  ON grid_infrastructure USING GIST (geom);
