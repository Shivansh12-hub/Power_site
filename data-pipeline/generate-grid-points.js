const { pool } = require('./db');
const { ADDITIONAL_GRID_CELLS } = require('./regional-defaults');

/**
 * Builds a ~50km x 50km polygon around (centerLat, centerLon) in SRID 4326.
 * Reuses the exact cos(lat) meridian scaling used by backend/db/seed.js.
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

async function generateGridPoints() {
  const client = await pool.connect();
  let inserted = 0;
  let updated = 0;

  try {
    await client.query('BEGIN');

    for (const loc of ADDITIONAL_GRID_CELLS) {
      const wkt = build50kmCellPolygonWkt(loc.centerLat, loc.centerLon);
      const existing = await client.query(
        'SELECT id FROM grid_cells WHERE region_name = $1 LIMIT 1',
        [loc.region_name]
      );

      if (existing.rows.length > 0) {
        await client.query(
          'UPDATE grid_cells SET geom = ST_GeomFromText($1, 4326) WHERE id = $2',
          [wkt, existing.rows[0].id]
        );
        updated += 1;
      } else {
        await client.query(
          `INSERT INTO grid_cells (geom, region_name)
           VALUES (ST_GeomFromText($1, 4326), $2)`,
          [wkt, loc.region_name]
        );
        inserted += 1;
      }
    }

    await client.query('COMMIT');

    const { rows: counts } = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM grid_cells) AS total_grid_cells,
        (SELECT COUNT(*)::int FROM cell_parameters) AS total_cell_parameters
    `);

    console.log(
      `Grid generation complete: inserted=${inserted}, updated=${updated}.`
    );
    console.log('Current DB counts:', counts[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

generateGridPoints().catch((err) => {
  console.error('Grid generation failed:', err);
  process.exit(1);
});
