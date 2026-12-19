const {
  isFiniteNumber,
  clamp01,
  scaleLinear,
  scaleInverse,
  scoreLandCover,
  buildResult,
} = require('./helpers');

const WIND_LAND_COVER_FACTORS = {
  barren_desert: 0.95,
  barren: 0.95,
  desert: 0.95,
  scrub: 0.95,
  shrubland: 0.95,
  grassland: 0.95,
  coastal_scrub_agricultural: 0.9,
  agricultural: 0.9,
  cropland: 0.9,
  dry_deciduous_scrub_plateau: 0.8,
  montane_forest_riverine: 0.2,
  forest: 0.2,
  dense_forest: 0.2,
  woodland: 0.2,
  urban: 0.0,
  built_up: 0.0,
  water: 0.0,
  wetland: 0.0,
  snow_ice: 0.0,
};

/**
 * Moderate elevation ridgelines favored (300-1200m optimal = 1.0),
 * coastal plains retain solid viability (0m = 0.65),
 * high-altitude extremes taper off (1200-3000m -> 0.0).
 */
function scaleWindElevation(elevation) {
  if (!isFiniteNumber(elevation)) return 0;
  if (elevation <= 0) return 0.65;
  if (elevation < 300) return 0.65 + 0.35 * (elevation / 300);
  if (elevation <= 1200) return 1.0;
  if (elevation < 3000) return clamp01((3000 - elevation) / 1800);
  return 0;
}

/**
 * Computes wind farm suitability score (0-100) from cell parameters.
 * Weights: wind_speed 50%, elevation 15%, grid_infra_distance_km 20%, land_cover_type 15%.
 */
function scoreWind(params = {}) {
  const breakdown = {
    wind_speed: scaleLinear(params.wind_speed, 4.0, 9.0) * 50,
    elevation: scaleWindElevation(params.elevation) * 15,
    grid_infra_distance_km: scaleInverse(params.grid_infra_distance_km, 5, 100) * 20,
    land_cover_type: scoreLandCover(params.land_cover_type, WIND_LAND_COVER_FACTORS) * 15,
  };

  return buildResult(breakdown);
}

module.exports = scoreWind;
