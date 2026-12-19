const { pool } = require('../db');
const { scoreSolar, scoreWind, scoreHydro, scoreNuclear } = require('./index');

const PLANT_SCORERS = [
  ['solar', scoreSolar],
  ['wind', scoreWind],
  ['hydro', scoreHydro],
  ['nuclear', scoreNuclear],
];

async function run() {
  try {
    const { rows } = await pool.query(`
      SELECT
        gc.id AS cell_id,
        gc.region_name,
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
      JOIN cell_parameters cp ON cp.cell_id = gc.id
      ORDER BY gc.id
    `);

    const tableRows = [];
    for (const cell of rows) {
      for (const [plantType, scorer] of PLANT_SCORERS) {
        const result = scorer(cell);
        tableRows.push({
          location_name: cell.region_name,
          plant_type: plantType,
          score: result.score,
          excluded: result.excluded ? 'y' : 'n',
          exclusion_reason: result.exclusion_reason || '',
          breakdown: JSON.stringify(result.breakdown),
        });
      }
    }

    console.log(`=== PowerSite Scoring Sanity Check (${tableRows.length} results across ${rows.length} cells) ===`);
    console.table(
      tableRows.map(({ location_name, plant_type, score, excluded }) => ({
        location_name,
        plant_type,
        score,
        excluded,
      }))
    );

    console.log('\n=== Detailed Breakdown & Exclusion Reasons ===');
    for (const r of tableRows) {
      const detail = r.excluded === 'y'
        ? `EXCLUDED (${r.exclusion_reason})`
        : r.breakdown;
      console.log(`- [${r.plant_type.toUpperCase()}] ${r.location_name}: ${r.score} | ${detail}`);
    }
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error('Scoring test failed:', err);
  process.exit(1);
});
