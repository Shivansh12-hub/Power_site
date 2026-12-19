const { pool, sleep, fetchWithRetry } = require('./db');
const { getEstimatesForRegion } = require('./regional-defaults');

// OpenTopoData SRTM 30m dataset (1 req/sec public rate limit, up to 100 locations/req)
const OPENTOPODATA_BASE = 'https://api.opentopodata.org/v1/srtm30m';
const REQUEST_DELAY_MS = 1250;
const OFFSET_KM = 1.0;

function round2(value) {
  return Math.round(value * 100) / 100;
}

function buildCardinalSamplePoints(lat, lon) {
  const deltaLat = OFFSET_KM / 111.32;
  const deltaLon = OFFSET_KM / (111.32 * Math.cos((lat * Math.PI) / 180));

  return [
    { label: 'center', lat, lon },
    { label: 'north', lat: Number((lat + deltaLat).toFixed(6)), lon },
    { label: 'south', lat: Number((lat - deltaLat).toFixed(6)), lon },
    { label: 'east', lat, lon: Number((lon + deltaLon).toFixed(6)) },
    { label: 'west', lat, lon: Number((lon - deltaLon).toFixed(6)) },
  ];
}

async function fetchElevationAndSlope(lat, lon) {
  const points = buildCardinalSamplePoints(lat, lon);
  const locationsParam = points.map((p) => `${p.lat},${p.lon}`).join('|');
  const url = `${OPENTOPODATA_BASE}?locations=${encodeURIComponent(locationsParam)}`;

  const data = await fetchWithRetry(url, {}, 1, 2000);
  if (data?.status !== 'OK' || !Array.isArray(data?.results) || data.results.length !== 5) {
    throw new Error(`Unexpected OpenTopoData response: ${JSON.stringify(data).slice(0, 200)}`);
  }

  const centerElev = data.results[0]?.elevation;
  if (typeof centerElev !== 'number' || !Number.isFinite(centerElev)) {
    throw new Error(`Center elevation is null/non-finite at (${lat}, ${lon})`);
  }

  const neighborSlopesDeg = [];
  for (let i = 1; i <= 4; i += 1) {
    const neighborElev = data.results[i]?.elevation;
    if (typeof neighborElev === 'number' && Number.isFinite(neighborElev)) {
      const riseMeters = Math.abs(neighborElev - centerElev);
      const slopeDeg = Math.atan(riseMeters / (OFFSET_KM * 1000)) * (180 / Math.PI);
      neighborSlopesDeg.push(slopeDeg);
    }
  }

  if (neighborSlopesDeg.length === 0) {
    throw new Error(`All 4 cardinal neighbor elevations were null around (${lat}, ${lon})`);
  }

  return {
    elevation: round2(centerElev),
    slope: round2(Math.max(...neighborSlopesDeg)),
    validNeighbors: neighborSlopesDeg.length,
  };
}

async function run() {
  const { rows: cells } = await pool.query(`
    SELECT
      id,
      region_name,
      ST_Y(centroid) AS lat,
      ST_X(centroid) AS lon
    FROM grid_cells
    ORDER BY id ASC
  `);

  console.log(`Fetching OpenTopoData SRTM30m elevation + 1km cardinal slope for ${cells.length} cells...`);

  let updatedCount = 0;
  const failures = [];

  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    try {
      const terrain = await fetchElevationAndSlope(cell.lat, cell.lon);
      const est = getEstimatesForRegion(cell.region_name);

      await pool.query(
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
          border_distance_km,
          last_updated
        )
        VALUES ($1, 0, 0, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
        ON CONFLICT (cell_id)
        DO UPDATE SET
          elevation = EXCLUDED.elevation,
          slope = EXCLUDED.slope,
          last_updated = CURRENT_TIMESTAMP`,
        [
          cell.id,
          terrain.elevation,
          terrain.slope,
          est.water_distance_km,
          est.water_type,
          est.population_density,
          est.major_city_distance_km,
          est.seismic_zone,
          est.land_cover_type,
          est.grid_infra_distance_km,
          est.border_distance_km,
        ]
      );

      updatedCount += 1;
      console.log(
        `[${i + 1}/${cells.length}] Cell #${cell.id} (${cell.region_name}): elevation=${terrain.elevation} m, slope=${terrain.slope}° (${terrain.validNeighbors}/4 neighbors)`
      );
    } catch (err) {
      failures.push({
        cell_id: cell.id,
        region_name: cell.region_name,
        lat: cell.lat,
        lon: cell.lon,
        error: err.message,
      });
      console.error(
        `[${i + 1}/${cells.length}] FAILED Cell #${cell.id} (${cell.region_name}): ${err.message}`
      );
    }

    if (i < cells.length - 1) {
      await sleep(REQUEST_DELAY_MS);
    }
  }

  console.log(`\nElevation ingestion finished: succeeded=${updatedCount}, failed=${failures.length}`);
  if (failures.length > 0) {
    console.log('Failures:', JSON.stringify(failures, null, 2));
  }

  await pool.end();
}

run().catch(async (err) => {
  console.error('Elevation script aborted:', err);
  await pool.end().catch(() => {});
  process.exit(1);
});
