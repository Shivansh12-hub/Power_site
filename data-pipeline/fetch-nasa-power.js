const { pool, sleep, fetchWithRetry } = require('./db');
const { getEstimatesForRegion } = require('./regional-defaults');

const NASA_POWER_BASE = 'https://power.larc.nasa.gov/api/temporal/climatology/point';
const REQUEST_DELAY_MS = 350;

function round2(value) {
  return Math.round(value * 100) / 100;
}

function isValidMetric(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > -900;
}

async function fetchNasaPowerPoint(lat, lon) {
  const params = new URLSearchParams({
    parameters: 'ALLSKY_SFC_SW_DWN,WS50M',
    community: 'RE',
    longitude: String(lon),
    latitude: String(lat),
    format: 'JSON',
  });

  const data = await fetchWithRetry(`${NASA_POWER_BASE}?${params.toString()}`, {}, 1, 1500);
  const solar = data?.properties?.parameter?.ALLSKY_SFC_SW_DWN?.ANN;
  const wind = data?.properties?.parameter?.WS50M?.ANN;

  if (!isValidMetric(solar) || !isValidMetric(wind)) {
    throw new Error(`Invalid NASA POWER metric values (solar=${solar}, wind=${wind})`);
  }

  return {
    solar_irradiance: round2(solar),
    wind_speed: round2(wind),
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

  console.log(`Fetching NASA POWER climatology (ALLSKY_SFC_SW_DWN, WS50M) for ${cells.length} cells...`);

  let updatedCount = 0;
  const failures = [];

  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    try {
      const metrics = await fetchNasaPowerPoint(cell.lat, cell.lon);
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
        VALUES ($1, $2, $3, 0, 0, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
        ON CONFLICT (cell_id)
        DO UPDATE SET
          solar_irradiance = EXCLUDED.solar_irradiance,
          wind_speed = EXCLUDED.wind_speed,
          last_updated = CURRENT_TIMESTAMP`,
        [
          cell.id,
          metrics.solar_irradiance,
          metrics.wind_speed,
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
        `[${i + 1}/${cells.length}] Cell #${cell.id} (${cell.region_name}): solar=${metrics.solar_irradiance} kWh/m2/d, wind_50m=${metrics.wind_speed} m/s`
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

  console.log(`\nNASA POWER ingestion finished: succeeded=${updatedCount}, failed=${failures.length}`);
  if (failures.length > 0) {
    console.log('Failures:', JSON.stringify(failures, null, 2));
  }

  await pool.end();
}

run().catch(async (err) => {
  console.error('NASA POWER script aborted:', err);
  await pool.end().catch(() => {});
  process.exit(1);
});
