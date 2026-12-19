import os
import psycopg2
from psycopg2.extras import RealDictCursor


def get_connection():
    """Connect to the PowerSite PostgreSQL/PostGIS database."""
    return psycopg2.connect(
        host=os.environ.get("PGHOST", "db"),
        port=int(os.environ.get("PGPORT", "5432")),
        dbname=os.environ.get("PGDATABASE", "powersite"),
        user=os.environ.get("PGUSER", "powersite"),
        password=os.environ.get("PGPASSWORD", "powersite_dev"),
    )


def fetch_grid_cells(conn):
    """Return all grid_cells with centroid, polygon bbox, and existing parameters ordered by id."""
    sql = """
        SELECT
            gc.id AS cell_id,
            gc.region_name,
            ST_X(gc.centroid) AS lon,
            ST_Y(gc.centroid) AS lat,
            ST_XMin(gc.geom) AS minx,
            ST_YMin(gc.geom) AS miny,
            ST_XMax(gc.geom) AS maxx,
            ST_YMax(gc.geom) AS maxy,
            cp.solar_irradiance,
            cp.wind_speed,
            cp.elevation,
            cp.slope,
            cp.water_distance_km,
            cp.water_type,
            cp.population_density,
            cp.population_density_local_10km,
            cp.major_city_distance_km,
            cp.seismic_zone,
            cp.land_cover_type,
            cp.grid_infra_distance_km,
            cp.border_distance_km
        FROM grid_cells gc
        LEFT JOIN cell_parameters cp ON cp.cell_id = gc.id
        ORDER BY gc.id;
    """
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute(sql)
        return cur.fetchall()
