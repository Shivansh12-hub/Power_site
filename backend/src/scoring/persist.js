const { pool } = require('../db');
const { scoreAll } = require('./index');

/**
 * Computes all 4 plant suitability scores for the given cell_id and upserts
 * them into plant_scores (one row per cell_id + plant_type).
 */
async function persistCellScores(cellId) {
  const client = await pool.connect();
  try {
    const paramResult = await client.query(
      `SELECT
        solar_irradiance,
        wind_speed,
        elevation,
        slope,
        water_distance_km,
        water_type,
        population_density,
        population_density_local_10km,
        major_city_distance_km,
        seismic_zone,
        land_cover_type,
        grid_infra_distance_km,
        border_distance_km
      FROM cell_parameters
      WHERE cell_id = $1
      ORDER BY last_updated DESC, id DESC
      LIMIT 1`,
      [cellId]
    );

    if (paramResult.rows.length === 0) {
      throw new Error(`No cell_parameters found for cell_id ${cellId}`);
    }

    const params = paramResult.rows[0];
    const resultsByPlant = scoreAll(params);

    await client.query('BEGIN');
    const persisted = [];

    for (const [plantType, result] of Object.entries(resultsByPlant)) {
      const upsertResult = await client.query(
        `INSERT INTO plant_scores (
          cell_id,
          plant_type,
          score,
          score_breakdown,
          excluded,
          exclusion_reason,
          computed_at
        )
        VALUES ($1, $2, $3, $4::jsonb, $5, $6, CURRENT_TIMESTAMP)
        ON CONFLICT (cell_id, plant_type)
        DO UPDATE SET
          score = EXCLUDED.score,
          score_breakdown = EXCLUDED.score_breakdown,
          excluded = EXCLUDED.excluded,
          exclusion_reason = EXCLUDED.exclusion_reason,
          computed_at = CURRENT_TIMESTAMP
        RETURNING
          id,
          cell_id,
          plant_type,
          score,
          score_breakdown,
          excluded,
          exclusion_reason,
          computed_at`,
        [
          cellId,
          plantType,
          result.score,
          JSON.stringify(result.breakdown),
          result.excluded,
          result.exclusion_reason,
        ]
      );
      persisted.push(upsertResult.rows[0]);
    }

    await client.query('COMMIT');
    return persisted;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = persistCellScores;
module.exports.persistCellScores = persistCellScores;
