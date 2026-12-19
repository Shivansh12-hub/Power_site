/**
 * Shared spatial geometry, parameter attribution, and live-normalization utilities
 * for PowerSite Explore Mode 1 and Mode 2.
 */

export const HALF_CELL_KM = 25;
const KM_PER_LAT_DEG = 111.32;

/**
 * Compute Leaflet [[south, west], [north, east]] bounds representing the same
 * ~50 km x 50 km analysis box centered on (lat, lon) that the backend uses.
 */
export function build50kmBoxBounds(lat, lon) {
  const halfLatDeg = HALF_CELL_KM / KM_PER_LAT_DEG;
  const kmPerLonDeg = KM_PER_LAT_DEG * Math.cos((lat * Math.PI) / 180);
  const halfLonDeg = HALF_CELL_KM / Math.max(kmPerLonDeg, 1e-6);

  return [
    [lat - halfLatDeg, lon - halfLonDeg],
    [lat + halfLatDeg, lon + halfLonDeg],
  ];
}

/**
 * Convert backend cell_bounds ({ minx, miny, maxx, maxy }) to Leaflet bounds.
 */
export function boundsFromCellBounds(cellBounds, fallbackLat, fallbackLon) {
  if (
    cellBounds &&
    Number.isFinite(cellBounds.miny) &&
    Number.isFinite(cellBounds.minx) &&
    Number.isFinite(cellBounds.maxy) &&
    Number.isFinite(cellBounds.maxx)
  ) {
    return [
      [cellBounds.miny, cellBounds.minx],
      [cellBounds.maxy, cellBounds.maxx],
    ];
  }
  return build50kmBoxBounds(fallbackLat, fallbackLon);
}

/**
 * Build an in-memory session cache key for rounded lat/lon coordinates (~110m precision).
 */
export function formatCacheKey(lat, lon) {
  return `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
}

/**
 * Format raw parameter value with unit for display in the Site Parameters section.
 */
export function formatParamValue(key, value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    const rounded = Number.isInteger(value) ? value : Number(value.toFixed(2));
    const meta = PARAMETER_METADATA[key];
    return meta?.unit ? `${rounded} ${meta.unit}` : String(rounded);
  }
  return String(value);
}

/**
 * Canonical source attribution metadata matching SPEC.md Data Sources & Accuracy Caveats.
 */
export const PARAMETER_METADATA = {
  solar_irradiance: {
    label: 'Solar Irradiance',
    unit: 'kWh/m²/day',
    sourceName: 'Global Solar Atlas',
    sourceUrl: 'https://globalsolaratlas.info',
  },
  wind_speed: {
    label: 'Wind Speed (50m)',
    unit: 'm/s',
    sourceName: 'NASA POWER',
    sourceUrl: 'https://power.larc.nasa.gov',
  },
  elevation: {
    label: 'Elevation',
    unit: 'm',
    sourceName: 'CGIAR-CSI SRTM v4.1 (90m)',
    sourceUrl: 'https://srtm.csi.cgiar.org',
  },
  slope: {
    label: 'Terrain Slope',
    unit: '°',
    sourceName: 'CGIAR-CSI SRTM v4.1 (90m)',
    sourceUrl: 'https://srtm.csi.cgiar.org',
  },
  water_distance_km: {
    label: 'Water Proximity',
    unit: 'km',
    sourceName: 'Natural Earth & OSM Rivers',
    sourceUrl: 'https://www.naturalearthdata.com',
  },
  water_type: {
    label: 'Nearest Water Type',
    unit: '',
    sourceName: 'Natural Earth & OSM Rivers',
    sourceUrl: 'https://www.naturalearthdata.com',
  },
  population_density: {
    label: 'Population Density (50km)',
    unit: 'people/km²',
    sourceName: 'WorldPop India 1km',
    sourceUrl: 'https://www.worldpop.org',
  },
  population_density_local_10km: {
    label: 'Local Pop. Density (10km)',
    unit: 'people/km²',
    sourceName: 'WorldPop India 1km',
    sourceUrl: 'https://www.worldpop.org',
  },
  major_city_distance_km: {
    label: 'Nearest Major City (500k+)',
    unit: 'km',
    sourceName: 'GeoNames',
    sourceUrl: 'https://www.geonames.org',
  },
  seismic_zone: {
    label: 'Seismic Zone (BIS)',
    unit: '',
    sourceName: 'BIS IS 1893 (data.gov.in)',
    sourceUrl: 'https://data.gov.in',
  },
  land_cover_type: {
    label: 'Land Cover',
    unit: '',
    sourceName: 'ESA WorldCover 2021',
    sourceUrl: 'https://esa-worldcover.org',
  },
  grid_infra_distance_km: {
    label: 'Grid Infrastructure Dist.',
    unit: 'km',
    sourceName: 'Local OSM >=132kV / Substations (PostGIS)',
    sourceUrl: 'https://www.openstreetmap.org',
  },
  border_distance_km: {
    label: 'Border Distance',
    unit: 'km',
    sourceName: 'Natural Earth Borders',
    sourceUrl: 'https://www.naturalearthdata.com',
  },
};

export const DISPLAY_PARAMETER_KEYS = [
  'solar_irradiance',
  'wind_speed',
  'elevation',
  'slope',
  'water_distance_km',
  'water_type',
  'land_cover_type',
  'population_density',
  'population_density_local_10km',
  'major_city_distance_km',
  'seismic_zone',
  'grid_infra_distance_km',
  'border_distance_km',
];

/**
 * Normalize a POST /api/score-point response into the same UI structure used by seeded cells.
 */
export function normalizeLiveScoreResult(payload, resolvedPlaceName) {
  const unavailableSet = new Set(payload?.unavailable_parameters || []);
  const rankedScores = (payload?.ranked_scores || []).map((row) => ({
    plant_type: row.plant_type,
    score: row.score,
    excluded: Boolean(row.excluded),
    exclusion_reason: row.exclusion_reason || null,
    // Backend scoreAll returns `breakdown`, whereas DB plant_scores uses `score_breakdown`
    score_breakdown: row.score_breakdown || row.breakdown || {},
  }));

  return {
    sourceType: 'live',
    title: resolvedPlaceName || `Custom Location (${Number(payload.lat).toFixed(4)}, ${Number(payload.lon).toFixed(4)})`,
    lat: Number(payload.lat),
    lon: Number(payload.lon),
    bounds: boundsFromCellBounds(payload.cell_bounds, Number(payload.lat), Number(payload.lon)),
    scores: rankedScores,
    parameters: payload.parameters || {},
    provenance: payload.provenance || {},
    unavailableParameters: Array.from(unavailableSet),
    timing: payload.timing || null,
  };
}
