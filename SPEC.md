# PowerSite — Project Specification

Power plant siting advisor for the Indian subcontinent.

## Database Schema (PostgreSQL + PostGIS)

grid_cells
- id (serial PK)
- geom (geometry: POLYGON, SRID 4326) -- 50km grid cell
- centroid (geometry: POINT, SRID 4326, derived from geom)
- region_name (text, nullable)

cell_parameters
- id (serial PK)
- cell_id (integer, FK -> grid_cells.id)
- solar_irradiance (float)        -- kWh/m2/day
- wind_speed (float)              -- m/s at hub height
- elevation (float)               -- meters
- slope (float)                   -- degrees
- water_distance_km (float)
- water_type (text, nullable)     -- 'freshwater' | 'coastal' | null if no nearby water
- population_density (float)             -- people/km2 (50km cell 7x7 mean; used for Nuclear > 150 exclusion)
- population_density_local_10km (float, nullable) -- people/km2 (~10km x 10km centered 7x7 mean; supplementary context only)
- major_city_distance_km (float)  -- distance to nearest major city (~500,000+ pop), distinct from population_density
- seismic_zone (integer)          -- 1-5, India zoning
- land_cover_type (text)
- grid_infra_distance_km (float, nullable)
- border_distance_km (float, nullable)
- last_updated (timestamp)

plant_scores
- id (serial PK)
- cell_id (integer, FK -> grid_cells.id)
- plant_type (text)               -- 'solar' | 'wind' | 'hydro' | 'nuclear'
- score (float)                   -- 0-100
- score_breakdown (jsonb)
- excluded (boolean)
- exclusion_reason (text, nullable)
- computed_at (timestamp)

historical_plants
- id (serial PK)
- name (text)
- plant_type (text)
- lat (float)
- lon (float)
- capacity_mw (float)
- commissioning_year (integer, nullable)
- source (text)

grid_infrastructure
- id (serial PK)
- osm_id (text)                 -- e.g. 'way/123', 'node/456', 'relation/789'
- feature_kind (text)           -- 'power=line' | 'power=substation'
- voltage_kv (float, nullable)  -- max parsed OSM voltage (kV) for power=line ways; null if untagged or substation
- geom (geometry: Geometry, SRID 4326, GiST indexed)

## Scoring Formulas

Each scoring function (`solar`, `wind`, `hydro`, `nuclear`) is a pure function accepting a `cell_parameters`-shaped object and returning:
`{ score: number (0-100), breakdown: { paramName: contributionPoints, ... }, excluded: boolean, exclusion_reason: string | null }`

When `excluded === true`, `score` is `0` and `breakdown` is `{}`. Otherwise, each parameter sub-score uses clamped min-max linear scaling in `[0, 1]` multiplied by its weight, rounded to 2 decimal places (`score` equals the sum of `breakdown` contributions).

### Missing-Parameter Policy (Live / Partial Data)
Live single-point extraction (`POST /api/score-point`) applies the exact same pure scoring functions as seeded cells under a **Conservative Zero Contribution** policy:
- Hard exclusions (`water_type`, `water_distance_km`, `seismic_zone`, `population_density`, `major_city_distance_km`, restricted `land_cover_type`) still apply whenever evaluated conditions are violated (for Hydro/Nuclear, missing cooling-water `water_type`/`water_distance_km` triggers hard exclusion).
- If a non-excluded soft-scoring parameter returns `null` / `'unavailable'` (for example, `grid_infra_distance_km` timing out on OSM Overpass, or transient failure on a remote API/COG), that factor contributes **`0` points** without renormalizing weights across remaining factors. This keeps total scores on a strict fixed `0–100` scale, preserves 100% parity with [helpers.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/helpers.js), and guarantees missing data never artificially inflates a score (reported transparently via `unavailable_parameters` and `provenance`).

Helper scaling functions:
- `scaleLinear(x, min, max)`: `0` for `x <= min`, `1` for `x >= max`, linear `(x - min) / (max - min)` in between.
- `scaleInverse(x, idealMax, worstMin)`: `1` for `x <= idealMax`, `0` for `x >= worstMin`, linear `(worstMin - x) / (worstMin - idealMax)` in between. (Returns `0` if `x` is null/missing.)

### 1. Solar (`solar.js`)
No hard exclusions.
- `solar_irradiance` (**40%**): `scaleLinear(solar_irradiance, 3.5, 6.5) * 40` (`<= 3.5 kWh/m2/day` -> 0 pts, `>= 6.5` -> 40 pts)
- `slope` (**20%**, flatter preferred): `scaleInverse(slope, 2, 15) * 20` (`<= 2°` -> 20 pts, `>= 15°` -> 0 pts)
- `grid_infra_distance_km` (**20%**, closer preferred): `scaleInverse(grid_infra_distance_km, 5, 100) * 20` (`<= 5 km` -> 20 pts, `>= 100 km` or null -> 0 pts)
- `land_cover_type` (**20%**): factor × 20
  - `barren_desert` / `barren` / `desert`: `1.00` (20 pts)
  - `dry_deciduous_scrub_plateau` / `scrub` / `shrubland` / `grassland`: `0.80` (16 pts)
  - `coastal_scrub_agricultural` / `agricultural` / `cropland`: `0.70` (14 pts)
  - `montane_forest_riverine` / `forest` / `dense_forest` / `woodland`: `0.15` (3 pts)
  - `urban` / `built_up` / `water` / `wetland` / `snow_ice`: `0.00` (0 pts)
  - other/unknown: `0.50` (10 pts)

### 2. Wind (`wind.js`)
No hard exclusions.
- `wind_speed` (**50%**): `scaleLinear(wind_speed, 4.0, 9.0) * 50` (`<= 4.0 m/s` -> 0 pts, `>= 9.0 m/s` -> 50 pts)
- `elevation` (**15%**, moderate ridgelines favored without heavily penalizing coastal plains): piecewise linear factor × 15
  - `0 m` -> `0.65`, rising linearly to `300 m` -> `1.00`
  - `300 m` to `1200 m` -> `1.00` (optimal moderate elevation/ridgelines)
  - `1200 m` to `3000 m` -> linear fall from `1.00` to `0.00`
  - `>= 3000 m` -> `0.00`
- `grid_infra_distance_km` (**20%**, closer preferred): `scaleInverse(grid_infra_distance_km, 5, 100) * 20` (`<= 5 km` -> 20 pts, `>= 100 km` or null -> 0 pts)
- `land_cover_type` (**15%**): factor × 15
  - `barren_desert` / `barren` / `desert` / `scrub` / `shrubland` / `grassland`: `0.95` (14.25 pts)
  - `coastal_scrub_agricultural` / `agricultural` / `cropland`: `0.90` (13.50 pts)
  - `dry_deciduous_scrub_plateau`: `0.80` (12.00 pts)
  - `montane_forest_riverine` / `forest` / `dense_forest` / `woodland`: `0.20` (3.00 pts)
  - `urban` / `built_up` / `water` / `wetland` / `snow_ice`: `0.00` (0 pts)
  - other/unknown: `0.50` (7.50 pts)

### 3. Hydro (`hydro.js`)
- **Hard Exclusions** (`excluded = true`, `score = 0`):
  - `water_type !== 'freshwater'`
  - `water_distance_km == null || water_distance_km > 5`
- **Soft Scoring** (only when not excluded):
  - `water_distance_km` (**35%**, closer preferred): `scaleInverse(water_distance_km, 0.5, 5.0) * 35` (`<= 0.5 km` -> 35 pts, `5.0 km` -> 0 pts)
  - `slope` (**35%**, steeper preferred for hydraulic head): `scaleLinear(slope, 2, 30) * 35` (`<= 2°` -> 0 pts, `>= 30°` -> 35 pts)
  - `elevation` (**15%**, higher elevation catchment/head favored): `scaleLinear(elevation, 200, 2500) * 15` (`<= 200 m` -> 0 pts, `>= 2500 m` -> 15 pts)
  - `grid_infra_distance_km` (**15%**, closer preferred): `scaleInverse(grid_infra_distance_km, 5, 100) * 15` (`<= 5 km` -> 15 pts, `>= 100 km` or null -> 0 pts)

### 4. Nuclear (`nuclear.js`)
- **Hard Exclusions** (`excluded = true`, `score = 0`) if ANY of:
  - `major_city_distance_km != null && major_city_distance_km < 30`
  - `seismic_zone >= 4`
  - `population_density > 150` (`50 km × 50 km` cell mean)
  - `water_type` is null (not `'freshwater'` or `'coastal'`) OR `water_distance_km == null || water_distance_km > 30` (insufficient cooling water access)
  - `land_cover_type` is non-buildable or strictly protected ecological/urban cover (`urban` / `built_up` / `water` / `wetland` / `mangrove` / `snow_ice` / `protected` / `ecologically_sensitive`)
  - *Investigated-and-Rejected 10 km Density Experiment & AERB Regulatory Note*: We implemented and tested checking a tighter `~10 km × 10 km` radius (`population_density_local_10km > 150`) to reduce `50 km`-box town dilution, but historical calibration proved it was **confounded by post-construction infrastructure**: WorldPop disaggregates population onto detected built-up footprints, concentrating `2,298–6,609/km²` spikes directly onto active reactor buildings and adjacent DAE/NPCIL residential colonies inside `10 km` (`KAIGA` rose `123.45 -> 160.96/km²`, dropping real Indian nuclear plant calibration eligibility from `1/9` to `0/9`), which is unrepresentative of pre-construction greenfield suitability. We therefore reverted Nuclear's exclusion gate to the `50 km` `population_density > 150` mean as the more defensible production choice, while retaining `population_density_local_10km` in PostgreSQL, `/data-pipeline-py`, and API payloads strictly as supplementary inspection context. More broadly, any flat density cap (`> 150/km²`) is an intentional modeling simplification of real Indian Atomic Energy Regulatory Board (**AERB**) siting regulations, which enforce discrete exclusion radii (`1.6 km` uninhabited Exclusion Zone, `5 km` Sterilized Zone, and city-population buffers) rather than a uniform regional density threshold.
- **Soft Scoring** (only when not excluded):
  - `water_distance_km` (**25%**, closer preferred; `freshwater` or `coastal` acceptable): `scaleInverse(water_distance_km, 2, 30) * 25` (`<= 2 km` -> 25 pts, `>= 30 km` -> 0 pts)
  - `grid_infra_distance_km` (**20%**, closer preferred): `scaleInverse(grid_infra_distance_km, 5, 100) * 20` (`<= 5 km` -> 20 pts, `>= 100 km` or null -> 0 pts)
  - `border_distance_km` (**15%**, farther preferred, land border assumption): `scaleLinear(border_distance_km, 50, 300) * 15` (`<= 50 km` or null -> 0 pts, `>= 300 km` -> 15 pts)
  - `land_cover_type` (**20%**): factor × 20 (heavy penalty on forests rather than blanket 50km-cell hard exclusion: a single forested centroid signals major MoEFCC diversion hurdles while preserving regional viability within a 2,500 km² cell such as Karwar/Kaiga, whereas wetlands/mangroves/protected zones/urban/water are hard-excluded above)
    - `barren_desert` / `barren` / `desert` / `bare_rock`: `1.00` (20 pts)
    - `dry_deciduous_scrub_plateau` / `scrub` / `shrubland` / `grassland`: `0.85` (17 pts)
    - `coastal_scrub_agricultural` / `agricultural` / `cropland`: `0.60` (12 pts)
    - `montane_forest_riverine` / `forest` / `dense_forest` / `woodland`: `0.05` (1 pt — heavy 95% penalty)
    - other/unknown: `0.50` (10 pts)
  - `slope` (**10%**, flatter preferred): `scaleInverse(slope, 2, 12) * 10` (`<= 2°` -> 10 pts, `>= 12°` -> 0 pts)
  - `elevation` (**10%**, lower/moderate elevation preferred): `scaleInverse(elevation, 500, 1500) * 10` (`<= 500 m` -> 10 pts, `>= 1500 m` -> 0 pts)

### Land Cover Classification Mapping (ESA WorldCover 2021 v200 -> `land_cover_type`)
`/data-pipeline-py/extract_land_cover.py` samples a `7×7` (`49`-point) interior grid spread across each cell's ~50 km polygon bounds from 10 m ESA WorldCover 2021 (`v200`), assigns `land_cover_type` using the mode across non-nodata samples (excluding coastal offshore `80` water pixels when terrestrial land classes are present), and maps ESA class codes into PowerSite's canonical categories:
- `10` (Tree cover) -> `'forest'`
- `20` (Shrubland) -> `'scrub'`
- `30` (Grassland) -> `'grassland'`
- `40` (Cropland) -> `'cropland'`
- `50` (Built-up) -> `'urban'`
- `60` (Bare / sparse vegetation) -> `'barren'`
- `70` (Snow and ice) -> `'snow_ice'`
- `80` (Permanent water bodies) -> `'water'`
- `90` (Herbaceous wetland) -> `'wetland'`
- `95` (Mangroves) -> `'wetland'`
- `100` (Moss and lichen) -> `'scrub'`

## Data Sources & Accuracy Caveats
All 13 spatial/environmental columns in `cell_parameters` are now populated from documented open geospatial datasets across all 34 grid cells (zero flat placeholder fields remain):

| Parameter | Source Dataset & Script | Spatial Method | Documented Accuracy Caveats |
|---|---|---|---|
| `solar_irradiance` | Global Solar Atlas LTA JSON API (`annual GHI / 365`, `/data-pipeline-py/extract_solar_wind.py`) | Cell centroid lookup | Represents 250 m–1 km centroid point rather than cell average |
| `wind_speed` | NASA POWER climatology (`WS50M` 50 m annual avg, `/data-pipeline/fetch-nasa-power.js`) | Cell centroid lookup (~50 km grid) | Coarse ~50 km grid at 50 m hub height; Global Wind Atlas skipped (no public `lat,lon` JSON API), under-representing localized coastal/ridgeline jets |
| `elevation`, `slope` | Local CGIAR-CSI SRTM v4.1 90 m merged India GeoTIFF (`india_srtm_90m.tif`, 32 `5°×5°` gap-filled tiles, `804.8 MB`, `/data-pipeline-py/build_local_srtm.py` & `/data-pipeline-py/extract_elevation.py`) | Canonicalized 6-decimal centroid elevation + max gradient across ±1 km N/S/E/W cardinal samples via shared `extract_elevation_from_src()` | 4-point 1 km sample approximates macro slope around centroid rather than full DEM zonal relief; `90 m` resolution smooths narrow Himalayan gorges by up to ~80 m / ~2° vs 30 m (`#21`, `#23`), while eliminating all live OpenTopoData timeouts |
| `water_distance_km`, `water_type` | Natural Earth 1:10m coastline (`196`) + rivers/lakes (`183`) + OSM pre-clipped India perennial rivers (`ecthiender/rivers-of-india`, `533` relations, `/data-pipeline-py/extract_water.py`) | Minimum WGS84 geodesic distance across `7×7` (`49`-pt) cell grid (`water_type = null` beyond `30 km`) | OSM river `relation` extract omits minor un-grouped streams/*khads*; `7×7` cell min picks the closest river touching anywhere inside a 2,500 km² cell |
| `population_density` | WorldPop 2020 India 1 km UN-adjusted unconstrained (`ind_pd_2020_1km_UNadj.tif`, `/data-pipeline-py/extract_population.py`) | Arithmetic mean across `7×7` (`49`-pt) `~50 km × 50 km` cell grid excluding `-99999.0` offshore/nodata pixels (`compute_population_for_cell()`) | Active Nuclear `> 150/km²` exclusion metric; averaging 2,500 km² smooths localized reactor colonies (`KAIGA 123.5/km²`) while penalizing populous coastal/rural corridors as a simplified proxy for AERB buffer zones |
| `population_density_local_10km` | WorldPop 2020 India 1 km UN-adjusted unconstrained (`ind_pd_2020_1km_UNadj.tif`, `/data-pipeline-py/extract_population.py`) | Arithmetic mean across `7×7` (`49`-pt) `~10 km × 10 km` box centered on `(lat, lon)` excluding `-99999.0` offshore/nodata pixels via shared `compute_local_population_density_for_point()` | **Supplementary context only (not used for exclusion)**: tested and rejected as a Nuclear gate because WorldPop assigns `2,298–6,609/km²` weights onto existing plant complexes and townships directly inside the `10 km` box |
| `major_city_distance_km` | GeoNames `cities15000.zip` (`102` Indian `pop >= 500,000` cities excluding `6` `PPLX` wards, `/data-pipeline-py/extract_city_distance.py`) | WGS84 geodesic distance from cell centroid | GeoNames census vintages vary slightly (e.g., Jhansi `<500k` places `#31` against Gwalior at `106.8 km`; Visakhapatnam suburb `Rasapudipalem` carries metro pop) |
| `seismic_zone` | BIS IS 1893:2016 hazard zones II–V shapefile (`data.gov.in` via BharAtlas / `india-geodata`, `17/173` valid zone polygons, `/data-pipeline-py/extract_seismic_zone.py`) | Centroid point-in-polygon (`geodesic_nearest` fallback) | `~50 km` cells straddling zone borders inherit the centroid's polygon zone |
| `land_cover_type` | ESA WorldCover 2021 v200 local merged overview-1 mosaic (`india_worldcover_40m.tif`, ~40 m resolution across 67 India tiles, `563.8 MB`, `/data-pipeline-py/build_local_worldcover.py` & `/data-pipeline-py/extract_land_cover.py`) | Modal class across `7×7` (`49`-pt) cell grid via shared `extract_land_cover_from_src()`, excluding offshore `80` water when terrestrial pixels exist | Uses local 40 m (`-ovr 1`) GeoTIFF mosaic instead of 5 GB raw 10 m tiles (~94.1% exact cell-mode match vs 10 m across 34 cells; `#10` & `#15` shifted on coastal mixes, `#32` unchanged); eliminates all remote `/vsicurl/` COG network delays |
| `grid_infra_distance_km` | Geofabrik `india-latest.osm.pbf` (`india-261215`, `1,644.0 MB`, `/data-pipeline-py/ingest_osm_grid.py`) -> PostGIS `grid_infrastructure` (`46,073` `power=line` ways [`43,456` / `94.32%` parsed `voltage_kv`, `31,892` at `>= 132 kV`] + `17,177` `power=substation` features = `63,250` rows, GiST + `(feature_kind, voltage_kv)` indexed) queried via shared `extract_grid_infra_for_cell()` / `compute_grid_infra_from_gdf()` | Filters `power=line` strictly to `voltage_kv >= 132` (taking `max` on multi-valued tags like `"132000;220000"`); if no qualifying `>= 132 kV` line sits within `25.0 km` of any cell sample point, falls back to `power=substation`. Computes arithmetic **mean** WGS84 geodesic distance across the `7×7` (`49`-pt) cell grid | Switched from cell-minimum to `7×7` mean alongside the `>= 132 kV` filter because India's dense `132 kV+` corridors intersected `32/34` `2,500 km²` boxes under `min()` (`0.00–3.42 km` saturation). Mean distance spreads the 34 cells over `1.29–25.37 km` (`22/34` `> 5 km`, `2` substation fallbacks); `power=substation` remains unfiltered so remote fallback areas may reflect 22–33 kV district substations |
| `border_distance_km` | Natural Earth 1:10m international boundary segments (`27` lines, `/data-pipeline-py/extract_borders.py`) | WGS84 geodesic distance from cell centroid | Uses Natural Earth linework rather than Survey of India cadastral LoC/LAC demarcations |

## Historical Plant Calibration (WRI Global Power Plant Database)
`historical_plants` is populated via `/data-pipeline-py/ingest_historical_plants.py` with **`1,201` real Indian power plants** (`country == 'IND'`) from the **WRI Global Power Plant Database** (`851` `solar`, `233` `hydro`, `108` `wind`, `9` `nuclear`; `388` thermal/biomass plants skipped: `253` Coal, `68` Gas, `50` Biomass, `17` Oil). Evaluating all `1,201` coordinates blindly through the live `POST /api/score-point` engine (`calibrated 2026-12-19`, full output in [calibration_results_full.csv](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/calibration_results_full.csv)) yields:
- **Overall**: `1,170 / 1,201` (`97.4%`) non-excluded under production `50 km` rules; mean `71.80` (all) / `73.70` (eligible).
- **Solar (`n = 851`)**: `851 / 851` (`100%`) eligible; mean `78.16`, median `78.47`, range `49.58–88.63` (`95.3%` `>= 70`; `>= 50 MW` utility subset mean `79.26`).
- **Wind (`n = 108`)**: `108 / 108` (`100%`) eligible; mean `60.85`, median `62.63`, range `36.78–72.40` (`90.7%` `>= 50`).
- **Hydro (`n = 233`)**: `210 / 233` (`90.1%`) eligible; mean `56.07` (all) / `62.21` (eligible, capacity-weighted `66.75`), median eligible `58.52`, range `21.14–94.99`. All `23` exclusions trace to un-relationed rivers omitted by `ecthiender/rivers-of-india` (`17`) or coastal Proximity overriding inland rivers in `water_type` (`6`).
- **Nuclear (`n = 9`)**:
  - *Production (`50 km > 150`, final reverted baseline)*: **`1 / 9` (`11.1%` — `KAIGA 880 MW`, `80.42`; mean `8.94` all / `80.42` eligible)**; `6` valid onshore sites exceed the `150/km²` `50 km`-box threshold (`187–909/km²`), `1` (`N.A.P.S`) also fails `Zone 4`, and `1` (`#509 KUNDANKULAM` CEA row) carries an erroneous offshore Arabian Sea coordinate (`8.1691, 77.1327`).
  - *Rejected `10 km` Experiment (`10 km > 150`)*: Briefly tested and rejected (`0 / 9` eligible, mean `0.00`) because zooming to `10 km` hits post-construction reactor/DAE township weights (`ctr = 2,298–6,609/km²`), pulling even `KAIGA` above `150` (`123.45 -> 160.96/km²`).

## API Endpoint Contracts
- `GET /test-db-connection`
  - Response `200`: `{ status: "ok", postgis_version: string }`
- `POST /api/score-all-cells`
  - Runs `persist.js` against every row in `grid_cells` and upserts all 4 plant types into `plant_scores`
  - Response `200`: `{ cells_scored: number, errors: Array<{ cell_id: number, error: string }> }`
- `GET /api/cells`
  - Returns all `grid_cells` with derived centroid coordinates for map plotting
  - Response `200`: `{ cells: Array<{ id: number, region_name: string | null, lat: number, lon: number }> }`
- `GET /api/cells/scores-by-type?plant_type=solar`
  - Returns ALL `grid_cells` (not limited/ranked) with their `score`, `excluded`, and `exclusion_reason` for the specified `plant_type`
  - Query params: `plant_type` (`'solar' | 'wind' | 'hydro' | 'nuclear'`, required)
  - Response `200`: `{ plant_type: string, cells: Array<{ cell_id: number, region_name: string | null, lat: number, lon: number, plant_type: string | null, score: number | null, excluded: boolean | null, exclusion_reason: string | null, computed_at: string | null }> }`
  - Response `400`: `{ error: string }` if `plant_type` is missing or invalid
- `GET /api/cells/locate?lat=27.15&lon=71.25`
  - Uses PostGIS `ST_Contains` to find the `grid_cells` polygon containing `(lon, lat)` and returns its metadata + `cell_parameters`
  - Query params: `lat` (`[-90, 90]`, required), `lon` (`[-180, 180]`, required)
  - Response `200`: `{ id: number, region_name: string | null, centroid: { lat: number, lon: number }, cell_parameters: object | null }`
  - Response `400`: `{ error: string }` if `lat` or `lon` is missing/invalid
  - Response `404`: `{ error: string, lat: number, lon: number }` if the point falls outside all seeded grid cells
- `GET /api/cells/:id/scores`
  - Returns cell metadata and all 4 `plant_scores` rows with full `score_breakdown`
  - Response `200`: `{ cell_id: number, region_name: string | null, lat: number, lon: number, scores: Array<{ id: number, cell_id: number, plant_type: string, score: number, score_breakdown: object, excluded: boolean, exclusion_reason: string | null, computed_at: string }> }`
  - Response `404`: `{ error: string }` if `cell_id` does not exist
- `GET /api/best-locations?plant_type=solar&limit=10`
  - Returns top N non-excluded cells for `plant_type` ordered by `score DESC`, joined with `grid_cells`
  - Query params: `plant_type` (`'solar' | 'wind' | 'hydro' | 'nuclear'`, required), `limit` (positive integer, optional, default `10`, max `100`)
  - Response `200`: `{ plant_type: string, limit: number, locations: Array<{ cell_id: number, region_name: string | null, lat: number, lon: number, plant_type: string, score: number, score_breakdown: object, excluded: boolean, computed_at: string }> }`
  - Response `400`: `{ error: string }` if `plant_type` is missing/invalid or `limit` is invalid
- `POST /api/score-point` (Express backend -> calls Python FastAPI `scoring-service` `POST /score-point` -> runs `scoreAll(parameters)`)
  - Body JSON: `{ lat: number, lon: number }` (`lat` in `[-90, 90]`, `lon` in `[-180, 180]`)
  - Response `200`: `{ lat: number, lon: number, cell_bounds: { minx, miny, maxx, maxy }, parameters: object (all 13 fields including population_density_local_10km), provenance: Record<string, "live_api" | "live_api_fallback" | "live_computed" | "unavailable">, unavailable_parameters: string[], missing_parameter_policy: "conservative_zero", scores: { solar, wind, hydro, nuclear }, ranked_scores: Array<{ plant_type, score, breakdown, excluded, exclusion_reason }>, timing: { total_ms, python_service_ms, node_overhead_ms, step_ms, performance_note }, details: { grid_sampling, diagnostics, errors } }`
  - Response `400`: `{ error: string }` on invalid/missing coordinates; `502` / `503` if Python `scoring-service` fails or is unreachable
- `GET /api/geocode/search?q=Nagpur&limit=5` (rate-limited OpenStreetMap Nominatim forward search relay)
  - Query params: `q` (string, length `2..200`, required), `limit` (positive integer `1..8`, optional, default `5`)
  - Sends descriptive HTTP `User-Agent` header (via Node `fetch`, since browsers strip custom `User-Agent` as a forbidden Fetch header) and paces outbound calls through a serialized `>= 1,100 ms` queue across all search/reverse requests; biases to Indian subcontinent (`countrycodes=in,np,bt,bd,lk,pk`)
  - Response `200`: `{ query: string, attribution: "Search by OpenStreetMap Nominatim", results: Array<{ place_id: number, display_name: string, name: string | null, lat: number, lon: number, category: string | null, type: string | null, addresstype: string | null, address: object | null }> }`
  - Response `400`: `{ error: string }` on invalid `q` or `limit`; `502` / `503` on upstream Nominatim error/timeout
- `GET /api/geocode/reverse?lat=21.1498&lon=79.0821` (rate-limited OpenStreetMap Nominatim reverse-geocode relay sharing the `>= 1,100 ms` queue)
  - Query params: `lat` (`[-90, 90]`, required), `lon` (`[-180, 180]`, required)
  - Response `200`: `{ lat: number, lon: number, display_name: string | null, name: string | null, addresstype: string | null, address: object | null, attribution: "Search by OpenStreetMap Nominatim", notice?: string }`
  - Response `400`: `{ error: string }` on missing/invalid coordinates; `502` / `503` on upstream Nominatim error/timeout
- **Python Microservice (`scoring-service`, port `8000`)**:
  - `GET /health` -> `{ status: "ok", startup_ms: number, preloaded_layers: object }`
  - `POST /score-point` body `{ lat: number, lon: number }` -> computes `~50 km` box around `(lat, lon)` using the shared `geo_utils` & `extract_*` pipeline helpers and returns `{ lat, lon, cell_bounds, parameters, provenance, metadata }` (`422` on invalid coordinates)

## Frontend Mode 1 Flow (`/explore?mode=location`)
- **Search & Nominatim Attribution**: Debounced place-name input (`650 ms` debounce + client `1,100 ms` request spacing + `"Search by OpenStreetMap Nominatim"` visible link near the search bar) routed via `GET /api/geocode/search`.
- **Pre-Analysis Confirmation Gate**: Picking a search result OR clicking any coordinate on the map triggers `GET /api/geocode/reverse`, draws a dashed `~50 km × 50 km` `<Rectangle>` (`build50kmBoxBounds` matching backend `25 / 111.32` & `cos(lat)` geometry) centered on the coordinate, and prompts `"You selected: [place name] ([lat], [lon])"` with **Confirm & Analyze** / **Choose a different location**. `POST /api/score-point` is never called before explicit user confirmation.
- **Contextual Loading, Unified Breakdown & Unavailable State**: While `POST /api/score-point` runs, the side panel shows an elapsed-seconds counter and dataset progress description; finished results use the shared `ScoreBreakdownList` & `SiteParametersList` components with clickable source-attribution links matching Mode 2 seeded cells, and render `"data unavailable for this location"` only if an upstream API/raster unexpectedly fails and populates `unavailable_parameters`. Because `grid_infra_distance_km` and `land_cover_type` now read pre-ingested local India data, normal Indian queries return `13/13` parameters with `unavailable_parameters: []`.
- **Session-Only In-Memory Cache**: Live point results are cached in React ref `liveCacheRef` (`Map`) keyed by `${lat.toFixed(3)},${lon.toFixed(3)}` and are intentionally never written to `localStorage` or `sessionStorage`.

## CORS Config
- Express `cors` middleware enabled in `/backend/src/index.js` allowing requests from `http://localhost:5173` (default Vite frontend dev server, configurable via `FRONTEND_ORIGIN` environment variable).

## Project Folder Structure
- /backend (Node.js + Express + pg)
  - /backend/src/index.js (Express app entrypoint & `/test-db-connection`)
  - /backend/src/routes/api.js (`/api/*` route handlers including `/score-point` & `/geocode/*`)
  - /backend/src/scoring (pure scoring functions `solar.js`, `wind.js`, `hydro.js`, `nuclear.js`, `index.js`, `helpers.js`, plus `persist.js` & `test-scoring.js`)
  - /backend/db (`schema.sql`, `migrations/` `001`–`006`, `migrate.js`, `seed.js`)
- /frontend (React + Vite + React Router + Leaflet / react-leaflet)
  - /frontend/src/App.jsx (router configuration: `/`, `/explore`, `/about`)
  - /frontend/src/components/Navbar.jsx (top navigation across routes)
  - /frontend/src/pages/HomePage.jsx (`/` landing page with Mode 1 & Mode 2 CTAs)
  - /frontend/src/pages/ExplorePage.jsx (`/explore` interactive map, Mode 1 search/confirm/live + Mode 2 seeded explorer)
  - /frontend/src/pages/AboutPage.jsx (`/about` data sources, scoring weights & limitations)
  - /frontend/src/api.js (backend API client, geocode throttle queue & live score calls)
  - /frontend/src/utils/spatialUtils.js (`build50kmBoxBounds`, source attribution map, live-response normalization & cache key formatting)
  - /frontend/src/leafletFix.js (Vite asset-import fix for Leaflet default marker icons)
- /data-pipeline (Node.js ingestion & validation scripts: `generate-grid-points.js`, `fetch-nasa-power.js`, `fetch-elevation.js`, `calibrate-historical-plants.js`, `regional-defaults.js`, `db.js`)
- /data-pipeline-py (Dockerized Python geospatial pipeline + always-on FastAPI `scoring-service` using `osgeo/gdal`, `rasterio`, `geopandas`, `psycopg2-binary`, `fastapi`, `uvicorn`, `osmium`: pre-ingestion & calibration helpers `download_osm_pbf.py`, `ingest_osm_grid.py`, `ingest_historical_plants.py`, `calibration_results_full.csv`, `build_local_worldcover.py`, `build_local_srtm.py`; refactored shared extractors in `geo_utils.py`, `live_apis.py` [`NASA POWER` only], `extract_solar_wind.py`, `extract_elevation.py`, `extract_land_cover.py`, `extract_water.py`, `extract_borders.py`, `extract_population.py`, `extract_city_distance.py`, `extract_seismic_zone.py`, `extract_grid_infra.py`, `db.py`, `.dockerignore`, and microservice `/data-pipeline-py/service/app.py`)
- SPEC.md, PROGRESS.md at root
