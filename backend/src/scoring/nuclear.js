const {
  isFiniteNumber,
  scaleLinear,
  scaleInverse,
  scoreLandCover,
  buildResult,
  buildExcluded,
} = require('./helpers');

const NUCLEAR_EXCLUDED_LAND_COVER_RE =
  /\b(urban|built_up|water|wetland|mangrove|mangroves|snow_ice|protected|ecologically_sensitive|sanctuary|national_park|biosphere|reserve)\b/;

const NUCLEAR_LAND_COVER_FACTORS = {
  barren_desert: 1.0,
  barren: 1.0,
  desert: 1.0,
  bare_rock: 1.0,
  dry_deciduous_scrub_plateau: 0.85,
  scrub: 0.85,
  shrubland: 0.85,
  grassland: 0.85,
  coastal_scrub_agricultural: 0.6,
  agricultural: 0.6,
  cropland: 0.6,
  // Heavy penalty (0.05) for forested land cover rather than blanket cell-level exclusion:
  // single-centroid tree cover signals major forest-clearance friction without ruling out
  // non-forested pockets within a 50km cell (e.g., Karwar/Kaiga belt).
  montane_forest_riverine: 0.05,
  forest: 0.05,
  dense_forest: 0.05,
  woodland: 0.05,
};

function isExcludedNuclearLandCover(landCoverType) {
  if (typeof landCoverType !== 'string' || landCoverType.trim() === '') {
    return false;
  }
  const normalized = landCoverType.trim().toLowerCase();
  return NUCLEAR_EXCLUDED_LAND_COVER_RE.test(normalized) ||
    /urban|built|water|wetland|mangrove|snow|protect|sanctuary|reserve/.test(normalized);
}

/**
 * Computes nuclear power plant suitability score (0-100) from cell parameters.
 * Hard exclusions: major_city_distance_km < 30, seismic_zone >= 4,
 * population_density > 150 (50km-cell mean; 10km local measure tested and rejected due to
 * WorldPop plant-township spikes around existing reactors),
 * water_type is null / water_distance_km > 30,
 * or non-buildable/ecologically protected land cover (urban, water, wetland, mangrove, snow_ice, protected).
 * Soft weights: water_distance_km 25%, grid_infra_distance_km 20%,
 * border_distance_km 15%, land_cover_type 20%, slope 10%, elevation 10%.
 */
function scoreNuclear(params = {}) {
  const reasons = [];

  if (isFiniteNumber(params.major_city_distance_km) && params.major_city_distance_km < 30) {
    reasons.push(`major_city_distance_km ${params.major_city_distance_km} km < 30 km minimum`);
  }
  if (isFiniteNumber(params.seismic_zone) && params.seismic_zone >= 4) {
    reasons.push(`seismic_zone ${params.seismic_zone} >= 4`);
  }
  if (isFiniteNumber(params.population_density) && params.population_density > 150) {
    reasons.push(`population_density ${params.population_density}/km2 > 150/km2 limit`);
  }
  if (isExcludedNuclearLandCover(params.land_cover_type)) {
    reasons.push(`land_cover_type '${params.land_cover_type}' is excluded/protected for nuclear siting`);
  }

  const hasCoolingWater = params.water_type === 'freshwater' || params.water_type === 'coastal';
  if (!hasCoolingWater || !isFiniteNumber(params.water_distance_km) || params.water_distance_km > 30) {
    const waterDetail = [];
    if (!hasCoolingWater) {
      const label = params.water_type === null || params.water_type === undefined
        ? 'null'
        : `'${params.water_type}'`;
      waterDetail.push(`water_type is ${label}`);
    }
    if (!isFiniteNumber(params.water_distance_km)) {
      waterDetail.push('water_distance_km is missing');
    } else if (params.water_distance_km > 30) {
      waterDetail.push(`water_distance_km ${params.water_distance_km} km > 30 km limit`);
    }
    reasons.push(`insufficient cooling water access (${waterDetail.join(', ')})`);
  }

  if (reasons.length > 0) {
    return buildExcluded(reasons.join('; '));
  }

  const breakdown = {
    water_distance_km: scaleInverse(params.water_distance_km, 2, 30) * 25,
    grid_infra_distance_km: scaleInverse(params.grid_infra_distance_km, 5, 100) * 20,
    border_distance_km: scaleLinear(params.border_distance_km, 50, 300) * 15,
    land_cover_type: scoreLandCover(params.land_cover_type, NUCLEAR_LAND_COVER_FACTORS) * 20,
    slope: scaleInverse(params.slope, 2, 12) * 10,
    elevation: scaleInverse(params.elevation, 500, 1500) * 10,
  };

  return buildResult(breakdown);
}

module.exports = scoreNuclear;
