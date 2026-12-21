/**
 * Shared spatial geometry, parameter attribution, plant-type theming,
 * and live-normalization utilities for PowerSite Explore Mode 1 and Mode 2.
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
 * Consistent 4-color plant-type visual theme tokens and educational context.
 */
export const PLANT_THEME = {
  solar: {
    key: 'solar',
    label: 'Solar',
    accent: '#C88719',
    deep: '#8A5808',
    tint: '#F7E8C8',
    border: '#E8CA8C',
    summary:
      'Prioritizes high GHI irradiance, gentle terrain slope, ≥132 kV grid proximity, and open scrub or barren cover.',
    advantages:
      'Fastest utility-scale build timeline, zero operational water cooling demand, and strong annual GHI across Rajasthan, Gujarat, and the Deccan plateau.',
    disadvantages:
      'Land-intensive (~2 hectares per MW), zero nighttime generation without storage, and sensitive to dust soiling and evacuation bottlenecks.',
    whyRealDataMatters:
      'Global Solar Atlas irradiance paired with 90 m SRTM slope and ESA WorldCover distinguishes flat barren desert from steep hills, croplands, or dense forest.',
  },
  wind: {
    key: 'wind',
    label: 'Wind',
    accent: '#557B59',
    deep: '#355438',
    tint: '#E2ECE2',
    border: '#BDD1BE',
    summary:
      'Weights 50 m hub-height wind speed alongside elevation profile, transmission distance, and low-roughness cover.',
    advantages:
      'High complementary monsoon generation, small turbine ground footprint that allows co-existing agriculture, and strong coastal/plateau corridors.',
    disadvantages:
      'Output fluctuates with seasonal wind regimes, narrow mountain-pass gusts are hard to predict from coarse grids, and turbine logistics need road access.',
    whyRealDataMatters:
      'Combining NASA POWER climatology with elevation and local ≥132 kV line distance separates viable Deccan/coastal belts from weak interior plains or forested valleys.',
  },
  hydro: {
    key: 'hydro',
    label: 'Hydro',
    accent: '#1D6B6E',
    deep: '#134A4C',
    tint: '#DCEBEB',
    border: '#A9CCCC',
    summary:
      'Balances perennial river distance, topographic head slope, basin elevation, and grid interconnection.',
    advantages:
      'Dispatchable baseload and peaking generation with high efficiency, long asset lifespan, and strong reservoir storage or run-of-river flexibility.',
    disadvantages:
      'Strict dependence on freshwater rivers and terrain head, ecological and displacement impacts, and exposure to glacial melt or monsoon variability.',
    whyRealDataMatters:
      'Exact WGS84 distance to 533 perennial OSM rivers plus 90 m SRTM terrain slope prevents scoring arid regions or flat coastal deltas as hydro candidates.',
  },
  nuclear: {
    key: 'nuclear',
    label: 'Nuclear',
    accent: '#B04E35',
    deep: '#7D301C',
    tint: '#F5DFD8',
    border: '#E2B5A7',
    summary:
      'Enforces strict seismic, population, and cooling-water buffers while scoring grid proximity, borders, and land cover.',
    advantages:
      'Compact high-density land footprint delivering firm, carbon-free baseload power independent of daily weather or seasonal monsoon shifts.',
    disadvantages:
      'Long licensing and construction horizons, heavy cooling-water requirements, strict seismic/population exclusions, and complex waste stewardship.',
    whyRealDataMatters:
      'BIS IS 1893 seismic zones, WorldPop density (50 km mean gate with 10 km local context), GeoNames 500k+ city buffers, and border distance prevent unsafe screening assumptions.',
  },
};

export const PLANT_ORDER = ['solar', 'wind', 'hydro', 'nuclear'];

/**
 * Canonical source attribution metadata matching SPEC.md Data Sources & Accuracy Caveats.
 * `aboutAnchor` links Explore source attributions directly to AboutPage detail cards;
 * `sourceUrl` retains the canonical external dataset URL.
 */
export const PARAMETER_METADATA = {
  solar_irradiance: {
    label: 'Solar Irradiance',
    unit: 'kWh/m²/day',
    sourceName: 'Global Solar Atlas',
    sourceUrl: 'https://globalsolaratlas.info',
    aboutAnchor: '#source-solar',
  },
  wind_speed: {
    label: 'Wind Speed (50m)',
    unit: 'm/s',
    sourceName: 'NASA POWER',
    sourceUrl: 'https://power.larc.nasa.gov',
    aboutAnchor: '#source-wind',
  },
  elevation: {
    label: 'Elevation',
    unit: 'm',
    sourceName: 'CGIAR-CSI SRTM v4.1 (90m)',
    sourceUrl: 'https://srtm.csi.cgiar.org',
    aboutAnchor: '#source-elevation',
  },
  slope: {
    label: 'Terrain Slope',
    unit: '°',
    sourceName: 'CGIAR-CSI SRTM v4.1 (90m)',
    sourceUrl: 'https://srtm.csi.cgiar.org',
    aboutAnchor: '#source-elevation',
  },
  water_distance_km: {
    label: 'Water Proximity',
    unit: 'km',
    sourceName: 'Natural Earth & OSM Rivers',
    sourceUrl: 'https://www.naturalearthdata.com',
    aboutAnchor: '#source-water',
  },
  water_type: {
    label: 'Nearest Water Type',
    unit: '',
    sourceName: 'Natural Earth & OSM Rivers',
    sourceUrl: 'https://www.naturalearthdata.com',
    aboutAnchor: '#source-water',
  },
  population_density: {
    label: 'Population Density (50km)',
    unit: 'people/km²',
    sourceName: 'WorldPop India 1km',
    sourceUrl: 'https://www.worldpop.org',
    aboutAnchor: '#source-population',
  },
  population_density_local_10km: {
    label: 'Local Pop. Density (10km)',
    unit: 'people/km²',
    sourceName: 'WorldPop India 1km',
    sourceUrl: 'https://www.worldpop.org',
    aboutAnchor: '#source-population',
  },
  major_city_distance_km: {
    label: 'Nearest Major City (500k+)',
    unit: 'km',
    sourceName: 'GeoNames',
    sourceUrl: 'https://www.geonames.org',
    aboutAnchor: '#source-cities',
  },
  seismic_zone: {
    label: 'Seismic Zone (BIS)',
    unit: '',
    sourceName: 'BIS IS 1893 (data.gov.in)',
    sourceUrl: 'https://data.gov.in',
    aboutAnchor: '#source-seismic',
  },
  land_cover_type: {
    label: 'Land Cover',
    unit: '',
    sourceName: 'ESA WorldCover 2021',
    sourceUrl: 'https://esa-worldcover.org',
    aboutAnchor: '#source-landcover',
  },
  grid_infra_distance_km: {
    label: 'Grid Infrastructure Dist.',
    unit: 'km',
    sourceName: 'Local OSM ≥132kV / Substations',
    sourceUrl: 'https://www.openstreetmap.org',
    aboutAnchor: '#source-grid',
  },
  border_distance_km: {
    label: 'Border Distance',
    unit: 'km',
    sourceName: 'Natural Earth Borders',
    sourceUrl: 'https://www.naturalearthdata.com',
    aboutAnchor: '#source-borders',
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
