const {
  isFiniteNumber,
  scaleLinear,
  scaleInverse,
  buildResult,
  buildExcluded,
} = require('./helpers');

/**
 * Computes hydroelectric plant suitability score (0-100) from cell parameters.
 * Hard exclusions: water_type !== 'freshwater' OR water_distance_km > 5 (or missing).
 * Weights: water_distance_km 35%, slope 35%, elevation 15%, grid_infra_distance_km 15%.
 */
function scoreHydro(params = {}) {
  const reasons = [];

  if (params.water_type !== 'freshwater') {
    const label = params.water_type === null || params.water_type === undefined
      ? 'null'
      : `'${params.water_type}'`;
    reasons.push(`water_type is ${label} (requires 'freshwater')`);
  }

  if (!isFiniteNumber(params.water_distance_km)) {
    reasons.push('water_distance_km is missing');
  } else if (params.water_distance_km > 5) {
    reasons.push(`water_distance_km ${params.water_distance_km} km exceeds 5 km limit`);
  }

  if (reasons.length > 0) {
    return buildExcluded(reasons.join('; '));
  }

  const breakdown = {
    water_distance_km: scaleInverse(params.water_distance_km, 0.5, 5.0) * 35,
    slope: scaleLinear(params.slope, 2, 30) * 35,
    elevation: scaleLinear(params.elevation, 200, 2500) * 15,
    grid_infra_distance_km: scaleInverse(params.grid_infra_distance_km, 5, 100) * 15,
  };

  return buildResult(breakdown);
}

module.exports = scoreHydro;
