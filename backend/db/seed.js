const { pool } = require('../src/db');

/**
 * Builds a ~50km x 50km polygon around (centerLat, centerLon) in SRID 4326.
 * Approximate degree deltas account for meridian convergence via cos(lat).
 */
function build50kmCellPolygonWkt(centerLat, centerLon) {
  const halfLatDeg = 25 / 111.32;
  const kmPerLonDeg = 111.32 * Math.cos((centerLat * Math.PI) / 180);
  const halfLonDeg = 25 / kmPerLonDeg;

  const minLat = Number((centerLat - halfLatDeg).toFixed(6));
  const maxLat = Number((centerLat + halfLatDeg).toFixed(6));
  const minLon = Number((centerLon - halfLonDeg).toFixed(6));
  const maxLon = Number((centerLon + halfLonDeg).toFixed(6));

  return `POLYGON((${minLon} ${minLat}, ${maxLon} ${minLat}, ${maxLon} ${maxLat}, ${minLon} ${maxLat}, ${minLon} ${minLat}))`;
}

const SAMPLE_LOCATIONS = [
  {
    region_name: 'Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt)',
    centerLat: 27.15,
    centerLon: 71.25,
    parameters: {
      solar_irradiance: 6.15,
      wind_speed: 5.8,
      elevation: 220.0,
      slope: 1.2,
      water_distance_km: 45.0,
      water_type: null,
      population_density: 17.0,
      major_city_distance_km: 205.0,
      seismic_zone: 3,
      land_cover_type: 'barren_desert',
      grid_infra_distance_km: 28.0,
      border_distance_km: 105.0,
    },
  },
  {
    region_name: 'Coastal Tamil Nadu (Muppandal-Thoothukudi Belt)',
    centerLat: 8.4,
    centerLon: 77.8,
    parameters: {
      solar_irradiance: 5.55,
      wind_speed: 8.2,
      elevation: 42.0,
      slope: 2.4,
      water_distance_km: 8.5,
      water_type: 'coastal',
      population_density: 360.0,
      major_city_distance_km: 35.0,
      seismic_zone: 2,
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 10.0,
      border_distance_km: 65.0,
    },
  },
  {
    region_name: 'Himalayan River Valley, Himachal Pradesh (Sutlej Basin)',
    centerLat: 31.48,
    centerLon: 77.78,
    parameters: {
      solar_irradiance: 4.8,
      wind_speed: 4.1,
      elevation: 1850.0,
      slope: 24.5,
      water_distance_km: 0.8,
      water_type: 'freshwater',
      population_density: 75.0,
      major_city_distance_km: 125.0,
      seismic_zone: 4,
      land_cover_type: 'montane_forest_riverine',
      grid_infra_distance_km: 18.0,
      border_distance_km: 80.0,
    },
  },
  {
    region_name: 'Inland Vindhyan Plateau, Madhya Pradesh (Panna-Damoh Belt)',
    centerLat: 24.4,
    centerLon: 79.95,
    parameters: {
      solar_irradiance: 5.3,
      wind_speed: 4.6,
      elevation: 380.0,
      slope: 3.2,
      water_distance_km: 6.5,
      water_type: 'freshwater',
      population_density: 90.0,
      major_city_distance_km: 135.0,
      seismic_zone: 2,
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 32.0,
      border_distance_km: 360.0,
    },
  },
];

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const loc of SAMPLE_LOCATIONS) {
      const wkt = build50kmCellPolygonWkt(loc.centerLat, loc.centerLon);
      const existing = await client.query(
        'SELECT id FROM grid_cells WHERE region_name = $1 LIMIT 1',
        [loc.region_name]
      );

      let cellId;
      if (existing.rows.length > 0) {
        cellId = existing.rows[0].id;
        await client.query(
          'UPDATE grid_cells SET geom = ST_GeomFromText($1, 4326) WHERE id = $2',
          [wkt, cellId]
        );
        await client.query('DELETE FROM cell_parameters WHERE cell_id = $1', [cellId]);
      } else {
        const inserted = await client.query(
          `INSERT INTO grid_cells (geom, region_name)
           VALUES (ST_GeomFromText($1, 4326), $2)
           RETURNING id`,
          [wkt, loc.region_name]
        );
        cellId = inserted.rows[0].id;
      }

      const p = loc.parameters;
      await client.query(
        `INSERT INTO cell_parameters (
          cell_id,
          solar_irradiance,
          wind_speed,
          elevation,
          slope,
          water_distance_km,
          water_type,
          population_density,
          major_city_distance_km,
          seismic_zone,
          land_cover_type,
          grid_infra_distance_km,
          border_distance_km
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          cellId,
          p.solar_irradiance,
          p.wind_speed,
          p.elevation,
          p.slope,
          p.water_distance_km,
          p.water_type,
          p.population_density,
          p.major_city_distance_km,
          p.seismic_zone,
          p.land_cover_type,
          p.grid_infra_distance_km,
          p.border_distance_km,
        ]
      );
    }

    await client.query('COMMIT');

    const { rows } = await client.query(`
      SELECT
        gc.id,
        gc.region_name,
        ROUND(ST_Y(gc.centroid)::numeric, 4) AS centroid_lat,
        ROUND(ST_X(gc.centroid)::numeric, 4) AS centroid_lon,
        cp.solar_irradiance,
        cp.wind_speed,
        cp.elevation,
        cp.water_distance_km,
        cp.water_type,
        cp.population_density,
        cp.major_city_distance_km,
        cp.seismic_zone
      FROM grid_cells gc
      JOIN cell_parameters cp ON cp.cell_id = gc.id
      ORDER BY gc.id
    `);

    console.log(`Seeded ${rows.length} sample grid cells and parameters:`);
    console.table(rows);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
