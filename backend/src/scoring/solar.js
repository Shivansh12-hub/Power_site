const { scaleLinear, scaleInverse, scoreLandCover, buildResult } = require('./helpers');

const SOLAR_LAND_COVER_FACTORS = {
  barren_desert: 1.0,
  barren: 1.0,
  desert: 1.0,
  bare_rock: 1.0,
  dry_deciduous_scrub_plateau: 0.8,
  scrub: 0.8,
  shrubland: 0.8,
  grassland: 0.8,
  coastal_scrub_agricultural: 0.7,
  agricultural: 0.7,
  cropland: 0.7,
  montane_forest_riverine: 0.15,
  forest: 0.15,
  dense_forest: 0.15,
  woodland: 0.15,
  urban: 0.0,
  built_up: 0.0,
  water: 0.0,
  wetland: 0.0,
  snow_ice: 0.0,
};

/**
 * Computes solar PV plant suitability score (0-100) from cell parameters.
 * Weights: solar_irradiance 40%, slope 20%, grid_infra_distance_km 20%, land_cover_type 20%.
 */
function scoreSolar(params = {}) {
  const breakdown = {
    solar_irradiance: scaleLinear(params.solar_irradiance, 3.5, 6.5) * 40,
    slope: scaleInverse(params.slope, 2, 15) * 20,
    grid_infra_distance_km: scaleInverse(params.grid_infra_distance_km, 5, 100) * 20,
    land_cover_type: scoreLandCover(params.land_cover_type, SOLAR_LAND_COVER_FACTORS) * 20,
  };

  return buildResult(breakdown);
}

module.exports = scoreSolar;
