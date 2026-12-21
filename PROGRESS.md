# PowerSite — Progress Log

## Completed

### 1. Core Schema, Scoring Engine & Backend API
- PostgreSQL + PostGIS schema ([schema.sql](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/db/schema.sql)), migrations `001`–`003`, Express API endpoints ([api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js)), and CORS (`http://localhost:5173`) operational with `powersite-postgis` (`PostGIS 3.4`).
- Updated [nuclear.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/nuclear.js), [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md), and [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx) for `land_cover_type`:
  - **Hard exclusions**: `urban`, `built_up`, `water`, `wetland`, `mangrove`, `snow_ice`, `protected`, `ecologically_sensitive`.
  - **Heavy penalty (`20%` weight, forest multiplier `0.05` = `1/20` pts)**: rebalanced weights (`water_distance_km` 25%, `grid_infra_distance_km` 20%, `border_distance_km` 15%, `land_cover_type` 20%, `slope` 10%, `elevation` 10%).

### 2. Dockerized Python Geospatial Environment (`/data-pipeline-py`)
- Built [Dockerfile](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/Dockerfile) (`ghcr.io/osgeo/gdal:ubuntu-small-latest`), [requirements.txt](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/requirements.txt) (`rasterio`, `geopandas`, `psycopg2-binary`, `requests`), [db.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/db.py), and [geo_utils.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/geo_utils.py), wired to `powersite-postgis` via [docker-compose.yml](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/docker-compose.yml) (`pipeline-py`, `PGHOST=db`) and excluded data/cache artifacts in [.gitignore](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/.gitignore).

### 3. Solar Irradiance & Wind Check (`extract_solar_wind.py`)
- **Solar (`34/34` succeeded)**: Queried unauthenticated **Global Solar Atlas LTA JSON API** (`https://api.globalsolaratlas.info/data/lta?loc=lat,lon`, converting annual `GHI / 365.0` to `kWh/m2/day`) via [extract_solar_wind.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_solar_wind.py).
- **Wind (retained NASA POWER `WS50M`)**: Verified Global Wind Atlas exposes only raster/area/WPS services without a public `lat,lon` JSON point API; kept NASA POWER 50 m wind speeds.

### 4. Land Cover Sampling Fix — 7×7 Grid Mode (`extract_land_cover.py`)
- **Methodology Fix (centroid pixel -> `7×7` cell-grid mode)**:
  - Single 10 m ESA WorldCover centroid sampling caused severe noise (e.g., `#13 Karwar-Goa` hitting an isolated 10 m `grassland` clearing inside dense Western Ghats forest, `#9 Spiti` and `#20 Tehri` landing on river/reservoir `water`, and `#6 Barmer` / `#12 Ratnagiri` / `#15 Ramanathapuram` / `#27 Anantapur` / `#28 Chitradurga` hitting town-center `urban` pixels).
  - Updated [extract_land_cover.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_land_cover.py) (with bounding boxes from [db.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/db.py), also documented in [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md) and [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx)) to sample **`7×7 = 49`** evenly-spaced interior points across each ~50 km polygon bounds (`1,666` points across `26` ESA WorldCover 2021 v200 COG tiles via 6 concurrent `/vsicurl/` workers).
  - Grouped each sample **point** individually by `3° × 3°` tile so cells straddling tile edges never fail, discarded nodata (`0`), and excluded offshore ocean water pixels (`80`) on coastal/island cells where terrestrial classes coexist (`#10 Kutch Coast` `13/36`, `#15 Ramanathapuram` `11/33`, `#34 South Andaman` `10/13`).
- **Before vs After Mode Changes (`15` of `34` cells updated vs single-centroid pixel)**:
  - `# 3 Himalayan River Valley, HP (Sutlej)`: `'grassland'` -> `'forest'` (`26/49`)
  - `# 6 Barmer Basin, Rajasthan`: `'urban'` -> `'scrub'` (`18/49`)
  - `# 8 Great Rann of Kutch (Khavda)`: `'cropland'` -> `'barren'` (`15/49`)
  - `# 9 Spiti Cold Desert, HP`: `'water'` -> `'barren'` (`34/49`)
  - `#10 Kutch Coast, Gujarat`: `'cropland'` -> `'scrub'` (`13/36`)
  - `#12 Konkan Coast (Ratnagiri)`: `'urban'` -> `'forest'` (`19/49`)
  - **`#13 Karwar-Goa Coast, Karnataka`: `'grassland'` -> `'forest'` (`33/49` points — target fix confirmed)**
  - `#15 Ramanathapuram Coast, TN`: `'urban'` -> `'grassland'` (`11/33`)
  - `#16 Coromandel Coast (Nagapattinam)`: `'forest'` -> `'cropland'` (`24/49`)
  - `#18 Visakhapatnam-Vizianagaram Coast`: `'cropland'` -> `'forest'` (`16/42`)
  - `#20 Upper Bhagirathi Valley (Tehri)`: `'water'` -> `'forest'` (`34/49`)
  - `#25 Satara-Koyna Ridgeline`: `'grassland'` -> `'cropland'` (`22/49`)
  - `#27 Rayalaseema Plateau (Anantapur)`: `'urban'` -> `'cropland'` (`33/49`)
  - `#28 Chitradurga-Davangere Corridor`: `'urban'` -> `'cropland'` (`27/49`)
  - `#32 Narmada-Chhindwara Basin, MP`: `'forest'` -> `'grassland'` (`22/49`)

### 5. Water Proximity Upgrade (`extract_water.py`)
- **Dataset Sourcing Outcome (Step 2a succeeded)**:
  - Downloaded pre-clipped **`ecthiender/rivers-of-india`** (`https://raw.githubusercontent.com/ecthiender/rivers-of-india/main/data/india-rivers.min.geojson`, `16.56 MB`, via resumable `-C -` transfer). Inspected `scripts/minify.sh` (`jq -c -M`), verifying geometries are **full-resolution unsimplified OSM coordinates** (`544` Indian river relations; filtered `intermittent != 'yes'` and `seasonal != 'yes'` -> **`533` perennial river relations**).
  - Also verified `data.hydrosheds.org` (`HydroRIVERS_v10_as_shp.zip`) aborted even 512 KB byte-range requests (`HR 512KB ERR: This operation was aborted`).
  - Updated [extract_water.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_water.py) to combine Natural Earth 1:10m coastline (`196`) + Natural Earth rivers & lakes (`183`) + the `533` perennial OSM India river relations, updating **34/34** cells.
- **Key River Distance Changes (Natural Earth -> India Rivers GeoJSON)**:
  - `#20 Upper Bhagirathi Valley (Tehri), Uttarakhand`: `26.54 km` -> **`0.19 km` (`Bhagirathi River`)** — now Hydro eligible (`62.04`)!
  - `# 9 Spiti Cold Desert, Himachal Pradesh`: `58.09 km (null)` -> **`0.03 km` (`Spiti River`)** — now Hydro eligible (`82.78`)!
  - `# 4 Inland Vindhyan Plateau, MP (Panna-Damoh)`: `111.73 km (null)` -> **`24.77 km` (`Ken`)** — Nuclear cooling exclusion resolved (`65.99`)!
  - `#32 Narmada-Chhindwara Basin, MP`: `64.87 km (null)` -> **`1.80 km` (`Chitarewa`)** — Nuclear (`88.53`) & Hydro (`41.76`) exclusions resolved!
  - `#33 Chhattisgarh Basin`: `52.72 km (null)` -> **`3.51 km` (`Lilagar`)** — now Hydro eligible (`26.72`).
  - `# 3 Himalayan River Valley, Himachal Pradesh (Sutlej Basin)`: `6.21 km` -> **`5.07 km` (`5.065 km`, `Sutlej River`, 14,167 vertices)** — `Sutlej River` IS present in the dataset and runs through Cell #3's 50 km box, but the seed centroid `(31.48, 77.78)` physically sits `65 m` outside Hydro's `5.00 km` centroid limit and OSM `relation` features omit minor *khad* tributaries (`Nogli Khad`), so `#3` remains Hydro-excluded (`water_distance_km 5.07 km > 5 km limit`).

### 6. International Border Distance (`extract_borders.py`)
- Computed exact WGS84 geodesic distances from all 34 centroids to India's 27 Natural Earth 1:10m international land/control boundary segments via [extract_borders.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_borders.py) (**34/34** updated).

### 7. Updated 34-Cell Scoring Matrix & Verification
- Recomputed all scores via `POST http://localhost:3001/api/score-all-cells` (`{"cells_scored":34,"errors":[]}`), checked `GET /api/best-locations`, and ran `npm --prefix backend run test:scoring` (`136 results across 34 cells`):

```text
id | region_name                                               | ghi  | ws50 | elev | slope | water_km | wtype      | land_cover | border_km | solar | wind  | hydro | nuclear
---+-----------------------------------------------------------+------+------+------+-------+----------+------------+------------+-----------+-------+-------+-------+--------
 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt)           | 5.56 | 5.04 |  157 |  0.40 |   162.42 | null       | barren     |      71.1 | 82.67 | 52.31 |  EXCL |    EXCL
 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi Belt)           | 5.47 | 5.63 |   39 |  0.29 |    16.58 | coastal    | grassland  |    1904.1 | 81.21 | 59.93 |  EXCL |    EXCL
 3 | Himalayan River Valley, Himachal Pradesh (Sutlej Basin)   | 4.78 | 2.50 | 1928 | 19.19 |     5.07 | freshwater | forest     |      87.0 |  37.3 | 29.19 |  EXCL |    EXCL
 4 | Inland Vindhyan Plateau, Madhya Pradesh (Panna-Damoh Belt)| 5.14 | 4.42 |  309 |  0.34 |    24.77 | freshwater | cropland   |     427.2 |  70.2 | 47.02 |  EXCL |   65.99
 5 | Bikaner Desert, Rajasthan                                 | 5.36 | 4.63 |  204 |  0.34 |   133.10 | null       | barren     |      96.3 | 81.19 | 50.29 |  EXCL |    EXCL
 6 | Barmer Basin, Rajasthan                                   | 5.58 | 5.35 |  190 |  0.80 |    53.10 | null       | scrub      |      75.4 |  78.5 | 55.57 |  EXCL |    EXCL
 7 | Bhadla-Phalodi Corridor, Rajasthan                        | 5.50 | 4.79 |  182 |  0.34 |   185.80 | null       | barren     |      50.2 | 85.16 | 53.62 |  EXCL |    EXCL
 8 | Great Rann of Kutch (Khavda), Gujarat                     | 5.55 | 5.90 |   38 |  1.60 |    94.61 | null       | barren     |      34.7 | 81.01 | 57.35 |  EXCL |    EXCL
 9 | Spiti Cold Desert, Himachal Pradesh                       | 5.18 | 3.57 | 3606 | 23.80 |     0.03 | freshwater | barren     |      38.3 | 49.81 | 21.62 | 82.78 |    EXCL
10 | Kutch Coast (Mandvi-Mundra), Gujarat                      | 5.61 | 6.32 |   33 |  0.29 |    10.58 | coastal    | scrub      |     139.3 | 82.19 | 65.89 |  EXCL |    EXCL
11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat              | 5.57 | 6.30 |   10 |  0.34 |    11.56 | coastal    | cropland   |     239.5 | 79.43 | 64.32 |  EXCL |    EXCL
12 | Konkan Coast (Ratnagiri), Maharashtra                     | 5.22 | 5.68 |  118 |  1.37 |     6.70 | coastal    | forest     |     844.8 | 63.55 |  49.3 |  EXCL |    EXCL
13 | Karwar-Goa Coast, Karnataka                               | 5.16 | 3.17 |    9 |  3.03 |     0.54 | coastal    | forest     |    1094.1 | 60.84 | 30.17 |  EXCL |   77.23
14 | Malabar Coast (Thrissur-Malappuram), Kerala               | 5.23 | 3.63 |   17 |  0.92 |    12.04 | coastal    | forest     |    1593.7 | 65.42 | 32.42 |  EXCL |    EXCL
15 | Ramanathapuram Coast, Tamil Nadu                          | 5.56 | 6.11 |   10 |  0.17 |     4.00 | freshwater | grassland  |    1749.5 | 80.75 | 62.54 | 20.73 |    EXCL
16 | Coromandel Coast (Nagapattinam), Tamil Nadu               | 5.40 | 6.22 |   10 |  0.34 |    10.68 | coastal    | cropland   |    1563.1 | 77.39 | 63.74 |  EXCL |    EXCL
17 | Krishna-Godavari Coast (Machilipatnam), Andhra Pradesh    | 5.12 | 5.72 |    8 |  0.11 |    12.49 | coastal    | cropland   |    1037.3 | 74.11 | 59.12 |  EXCL |    EXCL
18 | Visakhapatnam-Vizianagaram Coast, Andhra Pradesh          | 5.06 | 5.44 |   19 |  0.46 |     8.53 | coastal    | forest     |     719.2 | 62.78 | 46.43 |  EXCL |    EXCL
19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha           | 4.88 | 4.76 |    4 |  0.34 |     6.55 | freshwater | cropland   |     318.7 | 70.31 | 48.81 |  EXCL |    EXCL
20 | Upper Bhagirathi Valley (Tehri), Uttarakhand              | 4.96 | 2.38 |  755 |  9.87 |     0.19 | freshwater | forest     |     102.7 | 48.48 | 36.11 | 62.04 |    EXCL
21 | Alaknanda-Chamoli Valley, Uttarakhand                     | 4.63 | 2.28 | 1328 | 37.85 |     0.70 | freshwater | forest     |      63.5 | 34.09 | 32.93 |  87.8 |    EXCL
22 | Chenab Valley (Kishtwar), Jammu & Kashmir                 | 4.57 | 2.21 | 1892 | 22.59 |     3.85 | freshwater | forest     |     115.7 | 32.81 | 27.81 | 57.39 |    EXCL
23 | Teesta Valley (Mangan, North Sikkim), Sikkim              | 3.73 | 2.47 | 1814 | 29.81 |     2.33 | freshwater | forest     |      18.9 | 21.27 | 28.04 | 77.43 |    EXCL
24 | Subansiri-Siang Valley, Arunachal Pradesh                 | 3.50 | 2.33 |  621 | 19.90 |    22.19 | freshwater | forest     |     114.1 | 14.01 | 28.95 |  EXCL |    EXCL
25 | Satara-Koyna Ridgeline, Maharashtra                       | 5.23 | 5.32 | 1026 | 16.07 |    16.29 | freshwater | cropland   |     810.2 | 55.55 | 60.23 |  EXCL |    EXCL
26 | Vidarbha Plateau (Yavatmal-Wardha), Maharashtra           | 5.23 | 4.77 |  298 |  1.03 |    11.51 | freshwater | cropland   |     878.8 | 74.35 | 53.43 |  EXCL |    EXCL
27 | Rayalaseema Plateau (Anantapur), Andhra Pradesh           | 5.43 | 6.25 |  348 |  0.29 |    25.91 | freshwater | cropland   |    1275.1 | 77.79 | 69.11 |  EXCL |    EXCL
28 | Chitradurga-Davangere Corridor, Karnataka                 | 5.39 | 5.92 |  756 |  1.37 |    28.54 | freshwater | cropland   |    1255.2 |  77.7 | 66.23 |  EXCL |    EXCL
29 | Telangana Plateau (Nalgonda-Mahabubnagar), Telangana      | 5.30 | 5.40 |  312 |  0.57 |    26.83 | freshwater | cropland   |    1171.2 | 75.95 | 60.39 |  EXCL |    EXCL
30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), Uttar Pradesh   | 4.78 | 4.19 |  233 |  0.17 |     5.85 | freshwater | forest     |     189.5 | 58.95 | 37.68 |  EXCL |    EXCL
31 | Bundelkhand-Jhansi Plain, Uttar Pradesh                   | 5.09 | 4.41 |  203 |  0.23 |     6.89 | freshwater | cropland   |     383.4 | 72.84 | 48.58 |  EXCL |    EXCL
32 | Narmada-Chhindwara Basin, Madhya Pradesh                  | 5.20 | 4.78 |  947 |  1.55 |     1.80 | freshwater | grassland  |     670.6 |  74.6 | 53.05 | 41.76 |   88.53
33 | Chhattisgarh Basin (Bilaspur-Korba), Chhattisgarh         | 5.12 | 4.11 |  292 |  0.46 |     3.51 | freshwater | cropland   |     569.1 | 74.95 | 48.83 | 26.72 |    EXCL
34 | South Andaman Island (Port Blair Belt), Andaman & Nicobar | 5.00 | 6.05 |   22 |  1.20 |     0.30 | coastal    | forest     |    1144.2 | 54.59 | 45.22 |  EXCL |    EXCL
```

- **Ranking Callouts**:
  - **Nuclear**: `#13 Karwar-Goa Coast` dropped from **#1 (`93.23`) -> #2 (`77.23`)** once `7×7` grid mode restored `'forest'` (`1/20` pts vs `17/20`). Both Madhya Pradesh interior sites became cooling-water eligible and now sit at **#1 `#32 Narmada-Chhindwara Basin` (`88.53`)** and **#3 `#4 Inland Vindhyan Plateau (Panna-Damoh)` (`65.99`)**.
  - **Hydro**: Resolved **#2 `#9 Spiti Cold Desert` (`82.78`)**, **#4 `#20 Upper Bhagirathi (Tehri)` (`62.04`)**, `#32 Narmada-Chhindwara` (`41.76`), and `#33 Chhattisgarh` (`26.72`), behind **#1 `#21 Alaknanda-Chamoli` (`87.80`)** and **#3 `#23 Teesta` (`77.43`)**, with `#22 Chenab` at #5 (`57.39`). `#3 Sutlej Basin` dropped from `6.21 km` to **`5.07 km`**, remaining excluded by `65 m` (`> 5.00 km` centroid threshold), and `#24 Subansiri-Siang` remained excluded (`22.19 km` to Brahmaputra, since OSM `relation` rivers omit local Arunachal tributaries).
  - **Solar & Wind**: Removing town-center single-pixel `'urban'` outliers restored `#6 Barmer Basin` (`78.50`), `#8 Khavda` (`81.01`), `#15 Ramanathapuram` (`80.75`), and `#27 Rayalaseema` (`77.79`) into Solar Top 10 (`#7 Bhadla-Phalodi` still #1 at `85.16`), and pushed `#27 Rayalaseema` (`69.11`) and `#28 Chitradurga` (`66.23`) back to #1 and #2 in Wind.

### 8. Water Proximity Grid-Minimum Fix (`extract_water.py` + `geo_utils.py`)
- Extracted shared `DEFAULT_GRID_N = 7` and `build_cell_sample_points()` into [geo_utils.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/geo_utils.py), adding `geodesic_min_grid_distance()` (`shapely.STRtree` candidate search in cell-centered AEQD + `pyproj.Geod` WGS84 verification across all `49` sample points per ~50 km polygon).
- Updated [extract_water.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_water.py) to compute `water_distance_km` as the **minimum** distance across the `7×7` sample grid and set `water_type` from whichever water feature is closest overall (or `null` beyond `30 km`), then recomputed scores via `POST /api/score-all-cells` (`34/34` updated, Step 1 verification prior to population/city updates).
- **Key Before -> After Results (Centroid -> `7×7` Grid Minimum)**:
  - **`# 3 Himalayan River Valley, HP (Sutlej Basin)`**: `5.07 km (freshwater)` -> **`0.05 km (freshwater)` (`Sutlej River`)** — now well under the `5 km` Hydro threshold; **Hydro score jumped `EXCL -> 80.71` (#5 overall)**.
  - **`#24 Subansiri-Siang Valley, Arunachal Pradesh`**: `22.19 km (freshwater)` -> **`0.15 km (freshwater)` (`Dihang`)** — resolved Hydro exclusion (**`EXCL -> 68.34`**).
  - **`#25 Satara-Koyna Ridgeline, Maharashtra`**: `16.29 km (freshwater)` -> **`0.22 km (freshwater)` (`Krishna River`)** — resolved Hydro exclusion (**`EXCL -> 71.87`**, #6 overall).
  - **`# 4 Inland Vindhyan Plateau, MP (Panna-Damoh)`**: `24.77 km` -> **`2.16 km (freshwater)` (`Ken`)** — Hydro `EXCL -> 33.54`, pre-WorldPop Nuclear jumped `65.99 -> 86.18`.
  - **`#16 Coromandel Coast (Nagapattinam), TN`**: `10.68 km (coastal)` -> **`0.10 km (freshwater)` (`Cauvery`)** — Hydro `EXCL -> 48.58`.
  - **`#15 Ramanathapuram Coast, TN` & `#19 Odisha Coast`**: Flipped back from `'freshwater'` (`4.00 km` / `6.55 km`) to **`'coastal'`** (`0.07 km` / `0.08 km`), reverting `#15` Hydro `20.73 -> EXCL`.
  - **Other newly `<= 5 km` interior/arid cells**: `# 6 Barmer Basin` (`53.10 null -> 28.33 km freshwater`, `Luni` — temporarily enabled Nuclear at `54.75` prior to WorldPop update), `#26 Vidarbha` (`11.51 -> 0.16 km`), `#27 Rayalaseema` (`25.91 -> 0.27 km`), `#29 Telangana` (`26.83 -> 4.36 km`), `#30 Upper Ganga Plain` (`5.85 -> 0.20 km`), `#31 Bundelkhand-Jhansi` (`6.89 -> 0.01 km`).

### 9. WorldPop Population Density Ingestion (`extract_population.py`)
- Downloaded **WorldPop 2020 India Unconstrained 1 km UN-adjusted** GeoTIFF (`ind_pd_2020_1km_UNadj.tif`, `18,080,605` bytes, `EPSG:4326`, `30 arc-sec`, `nodata=-99999.0`) via HTTP/1.1 byte-range resume (`curl.exe --http1.1 -C -`) from `data.worldpop.org` (also verified on HDX).
- Wrote [extract_population.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_population.py) using `rasterio` to compute the **mean `population_density` (people/km²)** across the same `7×7` (`49`-point) cell grid, discarding `-99999.0` offshore/nodata pixels cleanly (e.g., `#34 South Andaman` used `17/49` terrestrial pixels; `#13 Karwar-Goa` `38/49`), updating **`34/34`** cells (`23` cells exceed `150/km2`, `16` cells flagged for large estimate discrepancies `>= 100/km2` or `>= 50%` error):

| ID | Region | Prev Est (/km²) | WorldPop Mean (/km²) | Valid Pts | Flag |
|---:|---|---:|---:|---:|---|
| 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt) | 17.0 | 21.97 | 49/49 | — |
| 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi Belt) | 360.0 | 362.40 | 42/49 | — |
| 3 | Himalayan River Valley, Himachal Pradesh (Sutlej Basin) | 75.0 | 89.85 | 49/49 | — |
| 4 | Inland Vindhyan Plateau, MP (Panna-Damoh Belt) | 90.0 | 172.04 | 49/49 | **LARGE DIFF (+91%, crosses >150)** |
| 5 | Bikaner Desert, Rajasthan | 78.0 | 324.24 | 49/49 | **LARGE DIFF (+316%)** |
| 6 | Barmer Basin, Rajasthan | 92.0 | 390.82 | 49/49 | **LARGE DIFF (+325%, crosses >150)** |
| 7 | Bhadla-Phalodi Corridor, Rajasthan | 45.0 | 42.74 | 49/49 | — |
| 8 | Great Rann of Kutch (Khavda), Gujarat | 28.0 | 18.14 | 46/49 | — |
| 9 | Spiti Cold Desert, Himachal Pradesh | 4.0 | 2.39 | 49/49 | — |
| 10 | Kutch Coast (Mandvi-Mundra), Gujarat | 120.0 | 209.62 | 37/49 | **LARGE DIFF (+75%)** |
| 11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat | 175.0 | 188.72 | 43/49 | — |
| 12 | Konkan Coast (Ratnagiri), Maharashtra | 195.0 | 255.44 | 34/49 | — |
| 13 | Karwar-Goa Coast, Karnataka | 140.0 | 158.88 | 38/49 | **Crosses >150 (+13%)** |
| 14 | Malabar Coast (Thrissur-Malappuram), Kerala | 920.0 | 1508.09 | 37/49 | **LARGE DIFF (+64%)** |
| 15 | Ramanathapuram Coast, Tamil Nadu | 320.0 | 440.55 | 34/49 | **LARGE DIFF (+120.6/km²)** |
| 16 | Coromandel Coast (Nagapattinam), Tamil Nadu | 580.0 | 659.11 | 35/49 | — |
| 17 | Krishna-Godavari Coast (Machilipatnam), AP | 490.0 | 450.91 | 39/49 | — |
| 18 | Visakhapatnam-Vizianagaram Coast, AP | 410.0 | 520.48 | 35/49 | **LARGE DIFF (+110.5/km²)** |
| 19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha | 540.0 | 832.31 | 40/49 | **LARGE DIFF (+54%)** |
| 20 | Upper Bhagirathi Valley (Tehri), Uttarakhand | 165.0 | 187.73 | 49/49 | — |
| 21 | Alaknanda-Chamoli Valley, Uttarakhand | 50.0 | 120.60 | 49/49 | **LARGE DIFF (+141%)** |
| 22 | Chenab Valley (Kishtwar), Jammu & Kashmir | 32.0 | 141.36 | 49/49 | **LARGE DIFF (+342%)** |
| 23 | Teesta Valley (Mangan, North Sikkim), Sikkim | 12.0 | 85.61 | 49/49 | **LARGE DIFF (+613%)** |
| 24 | Subansiri-Siang Valley, Arunachal Pradesh | 16.0 | 31.43 | 49/49 | **LARGE DIFF (+96%)** |
| 25 | Satara-Koyna Ridgeline, Maharashtra | 285.0 | 358.47 | 49/49 | — |
| 26 | Vidarbha Plateau (Yavatmal-Wardha), Maharashtra | 205.0 | 148.23 | 49/49 | **Drops <= 150/km² (-28%)** |
| 27 | Rayalaseema Plateau (Anantapur), Andhra Pradesh | 215.0 | 377.03 | 49/49 | **LARGE DIFF (+75%)** |
| 28 | Chitradurga-Davangere Corridor, Karnataka | 195.0 | 359.19 | 49/49 | **LARGE DIFF (+84%)** |
| 29 | Telangana Plateau (Nalgonda-Mahabubnagar), TS | 260.0 | 176.52 | 49/49 | — |
| 30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), UP | 820.0 | 783.20 | 49/49 | — |
| 31 | Bundelkhand-Jhansi Plain, Uttar Pradesh | 380.0 | 594.47 | 49/49 | **LARGE DIFF (+56%)** |
| 32 | Narmada-Chhindwara Basin, Madhya Pradesh | 145.0 | 104.34 | 49/49 | — |
| 33 | Chhattisgarh Basin (Bilaspur-Korba), CG | 280.0 | 308.75 | 49/49 | — |
| 34 | South Andaman Island (Port Blair Belt), A&N | 85.0 | 150.35 | 17/49 | **LARGE DIFF (+77%, crosses >150)** |

### 10. GeoNames Major City Distance Ingestion (`extract_city_distance.py`)
- Downloaded GeoNames `cities15000.zip` (`https://download.geonames.org/export/dump/cities15000.zip`), filtered to `country_code == 'IN'`, `feature_class == 'P'`, `population >= 500,000`, and excluded `6` intra-city neighborhood `PPLX` wards (`Navi Mumbai`, `Shivaji Nagar`, `Rohini`, `Dharavi`, `Jajmau`, `Karol Bagh`), leaving **`102` qualifying cities**.
- Wrote [extract_city_distance.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_city_distance.py) computing WGS84 ellipsoidal geodesic distances (`pyproj.Geod`) from each cell centroid to its nearest qualifying city (`34/34` updated; `1` cell `< 30 km`):

| ID | Region | Prev Est (km) | GeoNames Dist (km) | Nearest 500k+ City (Pop) |
|---:|---|---:|---:|---|
| 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran) | 205.0 | 200.18 | Jodhpur (1,056,191) |
| 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi) | 35.0 | 38.41 | Tirunelveli (1,435,844) |
| 3 | Himalayan River Valley, HP (Sutlej Basin) | 125.0 | 125.49 | Chandigarh (970,602) |
| 4 | Inland Vindhyan Plateau, MP (Panna-Damoh) | 135.0 | 136.56 | Jabalpur (1,081,677) |
| 5 | Bikaner Desert, Rajasthan | 25.0 | **23.02** | Bikaner (644,406) — `< 30 km` |
| 6 | Barmer Basin, Rajasthan | 175.0 | 170.72 | Jodhpur (1,056,191) |
| 7 | Bhadla-Phalodi Corridor, Rajasthan | 165.0 | 130.47 | Bikaner (644,406) |
| 8 | Great Rann of Kutch (Khavda), Gujarat | 290.0 | **155.92** | Jamnagar (600,943) — `-134.1 km` |
| 9 | Spiti Cold Desert, Himachal Pradesh | 210.0 | 206.24 | Chandigarh (970,602) |
| 10 | Kutch Coast (Mandvi-Mundra), Gujarat | 110.0 | 79.08 | Jamnagar (600,943) |
| 11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat | 105.0 | 86.26 | Jamnagar (600,943) |
| 12 | Konkan Coast (Ratnagiri), Maharashtra | 115.0 | 99.82 | Kolhapur (549,236) |
| 13 | Karwar-Goa Coast, Karnataka | 110.0 | 111.93 | Hubballi (943,788) |
| 14 | Malabar Coast (Thrissur-Malappuram), Kerala | 45.0 | 62.47 | Kozhikode (550,440) |
| 15 | Ramanathapuram Coast, Tamil Nadu | 95.0 | 97.29 | Madurai (1,465,625) |
| 16 | Coromandel Coast (Nagapattinam), Tamil Nadu | 120.0 | 115.22 | Tiruchirappalli (1,022,518) |
| 17 | Krishna-Godavari Coast (Machilipatnam), AP | 62.0 | 57.95 | Vijayawada (1,143,232) |
| 18 | Visakhapatnam-Vizianagaram Coast, AP | 35.0 | 32.77 | Rasapudipalem / Visakhapatnam metro (1,728,128) |
| 19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha | 65.0 | 64.17 | Cuttack (610,189) |
| 20 | Upper Bhagirathi Valley (Tehri), Uttarakhand | 48.0 | 43.69 | Dehradun (522,081) |
| 21 | Alaknanda-Chamoli Valley, Uttarakhand | 130.0 | 126.80 | Dehradun (522,081) |
| 22 | Chenab Valley (Kishtwar), Jammu & Kashmir | 110.0 | 107.54 | Jammu (576,198) |
| 23 | Teesta Valley (Mangan, North Sikkim), Sikkim | 95.0 | 93.85 | Siliguri (515,574) |
| 24 | Subansiri-Siang Valley, Arunachal Pradesh | 240.0 | **370.74** | Guwahati (962,334) — `+130.7 km` |
| 25 | Satara-Koyna Ridgeline, Maharashtra | 95.0 | 99.19 | Kolhapur (549,236) |
| 26 | Vidarbha Plateau (Yavatmal-Wardha), MH | 90.0 | 93.84 | Amravati (647,057) |
| 27 | Rayalaseema Plateau (Anantapur), AP | 180.0 | 188.98 | Bengaluru (8,495,492) |
| 28 | Chitradurga-Davangere Corridor, Karnataka | 185.0 | 184.80 | Hubballi (943,788) |
| 29 | Telangana Plateau (Nalgonda-Mahabubnagar), TS | 75.0 | 79.08 | Hyderabad (6,993,262) |
| 30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), UP | 55.0 | 59.53 | Meerut (1,223,184) |
| 31 | Bundelkhand-Jhansi Plain, Uttar Pradesh | 30.0 | **106.82** | Gwalior (1,054,420) — Jhansi <500k in GeoNames |
| 32 | Narmada-Chhindwara Basin, Madhya Pradesh | 115.0 | 138.05 | Jabalpur (1,081,677) |
| 33 | Chhattisgarh Basin (Bilaspur-Korba), CG | 45.0 | **140.75** | Raipur (1,027,264) — Bilaspur/Korba <500k |
| 34 | South Andaman Island (Port Blair Belt), A&N | 1200.0 | 1205.27 | Bhubaneswar (885,363) |

### 11. Recomputed 34-Cell Scoring Matrix & Nuclear Exclusion Changes
- Recomputed all scores via `POST /api/score-all-cells` (`{"cells_scored":34,"errors":[]}`), verified `GET /api/best-locations`, and ran `npm --prefix backend run test:scoring` (`136 results across 34 cells`):

```text
id | region_name                                               | water_km | wtype      | pop_dens | city_km | seis | lc        | solar | wind  | hydro | nuclear | nuclear_exclusion_reason
---+-----------------------------------------------------------+----------+------------+----------+---------+------+-----------+-------+-------+-------+---------+-------------------------------------------------------------------------------------------------------------------------------------------
 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt)           |   133.55 | null       |    21.97 |  200.18 |    3 | barren    | 82.67 | 52.31 |  EXCL |    EXCL | insufficient cooling water access (water_type is null, water_distance_km 133.55 km > 30 km limit)
 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi Belt)           |     0.57 | coastal    |   362.40 |   38.41 |    2 | grassland | 81.21 | 59.93 |  EXCL |    EXCL | population_density 362.4/km2 > 150/km2 limit
 3 | Himalayan River Valley, Himachal Pradesh (Sutlej Basin)   |     0.05 | freshwater |    89.85 |  125.49 |    4 | forest    | 37.30 | 29.19 | 80.71 |    EXCL | seismic_zone 4 >= 4
 4 | Inland Vindhyan Plateau, Madhya Pradesh (Panna-Damoh Belt)|     2.16 | freshwater |   172.04 |  136.56 |    2 | cropland  | 70.20 | 47.02 | 33.54 |    EXCL | population_density 172.04/km2 > 150/km2 limit
 5 | Bikaner Desert, Rajasthan                                 |   106.55 | null       |   324.24 |   23.02 |    3 | barren    | 81.19 | 50.29 |  EXCL |    EXCL | major_city_distance_km 23.02 km < 30 km minimum; population_density 324.24/km2 > 150/km2 limit; insufficient cooling water (>30 km)
 6 | Barmer Basin, Rajasthan                                   |    28.33 | freshwater |   390.82 |  170.72 |    3 | scrub     | 78.50 | 55.57 |  EXCL |    EXCL | population_density 390.82/km2 > 150/km2 limit
 7 | Bhadla-Phalodi Corridor, Rajasthan                        |   158.41 | null       |    42.74 |  130.47 |    3 | barren    | 85.16 | 53.62 |  EXCL |    EXCL | insufficient cooling water access (water_type is null, water_distance_km 158.41 km > 30 km limit)
 8 | Great Rann of Kutch (Khavda), Gujarat                     |    73.19 | null       |    18.14 |  155.92 |    5 | barren    | 81.01 | 57.35 |  EXCL |    EXCL | seismic_zone 5 >= 4; insufficient cooling water access (water_type is null, water_distance_km 73.19 km > 30 km limit)
 9 | Spiti Cold Desert, Himachal Pradesh                       |     0.03 | freshwater |     2.39 |  206.24 |    4 | barren    | 49.81 | 21.62 | 82.78 |    EXCL | seismic_zone 4 >= 4
10 | Kutch Coast (Mandvi-Mundra), Gujarat                      |     0.03 | coastal    |   209.62 |   79.08 |    5 | scrub     | 82.19 | 65.89 |  EXCL |    EXCL | seismic_zone 5 >= 4; population_density 209.62/km2 > 150/km2 limit
11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat              |     0.16 | coastal    |   188.72 |   86.26 |    3 | cropland  | 79.43 | 64.32 |  EXCL |    EXCL | population_density 188.72/km2 > 150/km2 limit
12 | Konkan Coast (Ratnagiri), Maharashtra                     |     0.66 | coastal    |   255.44 |   99.82 |    4 | forest    | 63.55 | 49.30 |  EXCL |    EXCL | seismic_zone 4 >= 4; population_density 255.44/km2 > 150/km2 limit
13 | Karwar-Goa Coast, Karnataka                               |     0.21 | coastal    |   158.88 |  111.93 |    3 | forest    | 60.84 | 30.17 |  EXCL |    EXCL | population_density 158.88/km2 > 150/km2 limit
14 | Malabar Coast (Thrissur-Malappuram), Kerala               |     0.68 | coastal    |  1508.09 |   62.47 |    3 | forest    | 65.42 | 32.42 |  EXCL |    EXCL | population_density 1508.09/km2 > 150/km2 limit
15 | Ramanathapuram Coast, Tamil Nadu                          |     0.07 | coastal    |   440.55 |   97.29 |    2 | grassland | 80.75 | 62.54 |  EXCL |    EXCL | population_density 440.55/km2 > 150/km2 limit
16 | Coromandel Coast (Nagapattinam), Tamil Nadu               |     0.10 | freshwater |   659.11 |  115.22 |    2 | cropland  | 77.39 | 63.74 | 48.58 |    EXCL | population_density 659.11/km2 > 150/km2 limit
17 | Krishna-Godavari Coast (Machilipatnam), Andhra Pradesh    |     0.20 | coastal    |   450.91 |   57.95 |    3 | cropland  | 74.11 | 59.12 |  EXCL |    EXCL | population_density 450.91/km2 > 150/km2 limit
18 | Visakhapatnam-Vizianagaram Coast, Andhra Pradesh          |     0.10 | coastal    |   520.48 |   32.77 |    2 | forest    | 62.78 | 46.43 |  EXCL |    EXCL | population_density 520.48/km2 > 150/km2 limit
19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha           |     0.08 | coastal    |   832.31 |   64.17 |    3 | cropland  | 70.31 | 48.81 |  EXCL |    EXCL | population_density 832.31/km2 > 150/km2 limit
20 | Upper Bhagirathi Valley (Tehri), Uttarakhand              |     0.19 | freshwater |   187.73 |   43.69 |    4 | forest    | 48.48 | 36.11 | 62.04 |    EXCL | seismic_zone 4 >= 4; population_density 187.73/km2 > 150/km2 limit
21 | Alaknanda-Chamoli Valley, Uttarakhand                     |     0.04 | freshwater |   120.60 |  126.80 |    5 | forest    | 34.09 | 32.93 | 89.36 |    EXCL | seismic_zone 5 >= 4
22 | Chenab Valley (Kishtwar), Jammu & Kashmir                 |     0.10 | freshwater |   141.36 |  107.54 |    4 | forest    | 32.81 | 27.81 | 83.45 |    EXCL | seismic_zone 4 >= 4
23 | Teesta Valley (Mangan, North Sikkim), Sikkim              |     0.06 | freshwater |    85.61 |   93.85 |    4 | forest    | 21.27 | 28.04 | 91.66 |    EXCL | seismic_zone 4 >= 4
24 | Subansiri-Siang Valley, Arunachal Pradesh                 |     0.15 | freshwater |    31.43 |  370.74 |    5 | forest    | 14.01 | 28.95 | 68.34 |    EXCL | seismic_zone 5 >= 4
25 | Satara-Koyna Ridgeline, Maharashtra                       |     0.22 | freshwater |   358.47 |   99.19 |    4 | cropland  | 55.55 | 60.23 | 71.87 |    EXCL | seismic_zone 4 >= 4; population_density 358.47/km2 > 150/km2 limit
26 | Vidarbha Plateau (Yavatmal-Wardha), Maharashtra           |     0.16 | freshwater |   148.23 |   93.84 |    2 | cropland  | 74.35 | 53.43 | 48.59 |   89.26 | -
27 | Rayalaseema Plateau (Anantapur), Andhra Pradesh           |     0.27 | freshwater |   377.03 |  188.98 |    2 | cropland  | 77.79 | 69.11 | 49.55 |    EXCL | population_density 377.03/km2 > 150/km2 limit
28 | Chitradurga-Davangere Corridor, Karnataka                 |     7.24 | freshwater |   359.19 |  184.80 |    2 | cropland  | 77.70 | 66.23 |  EXCL |    EXCL | population_density 359.19/km2 > 150/km2 limit
29 | Telangana Plateau (Nalgonda-Mahabubnagar), Telangana      |     4.36 | freshwater |   176.52 |   79.08 |    2 | cropland  | 75.95 | 60.39 | 19.13 |    EXCL | population_density 176.52/km2 > 150/km2 limit
30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), Uttar Pradesh   |     0.20 | freshwater |   783.20 |   59.53 |    4 | forest    | 58.95 | 37.68 | 49.43 |    EXCL | seismic_zone 4 >= 4; population_density 783.2/km2 > 150/km2 limit
31 | Bundelkhand-Jhansi Plain, Uttar Pradesh                   |     0.01 | freshwater |   594.47 |  106.82 |    2 | cropland  | 72.84 | 48.58 | 48.28 |    EXCL | population_density 594.47/km2 > 150/km2 limit
32 | Narmada-Chhindwara Basin, Madhya Pradesh                  |     0.00 | freshwater |   104.34 |  138.05 |    3 | grassland | 74.60 | 53.05 | 51.87 |   88.53 | -
33 | Chhattisgarh Basin (Bilaspur-Korba), Chhattisgarh         |     0.14 | freshwater |   308.75 |  140.75 |    2 | cropland  | 74.95 | 48.83 | 50.13 |    EXCL | population_density 308.75/km2 > 150/km2 limit
34 | South Andaman Island (Port Blair Belt), Andaman & Nicobar |     0.05 | coastal    |   150.35 | 1205.27 |    5 | forest    | 54.59 | 45.22 |  EXCL |    EXCL | seismic_zone 5 >= 4; population_density 150.35/km2 > 150/km2 limit
```

- **Nuclear Exclusion Status Changes (After WorldPop + GeoNames)**:
  - **`#26 Vidarbha Plateau (Yavatmal-Wardha), Maharashtra` (`EXCL -> 89.26`, now #1 Nuclear)**: WorldPop mean dropped `205 -> 148.23/km2` (just below the `150/km2` cutoff), paired with real `93.84 km` city distance and `0.16 km` Wardha freshwater access.
  - **`#32 Narmada-Chhindwara Basin, Madhya Pradesh` (`88.53 -> 88.53`, now #2 Nuclear)**: Remained eligible (`104.34/km2 <= 150`, `138.05 km` from Jabalpur).
  - **`# 4 Inland Vindhyan Plateau, MP (Panna-Damoh Belt)` (`86.18 -> EXCL`)**: WorldPop mean rose `90.0 -> 172.04/km2` (`> 150/km2` limit due to Damoh/rural towns in the 50 km box).
  - **`#13 Karwar-Goa Coast, Karnataka` (`77.23 -> EXCL`)**: WorldPop terrestrial mean (`38/49` points) rose `140.0 -> 158.88/km2` (`> 150/km2` limit), excluding it (noting real-world Kaiga sits further inland inside forested Uttara Kannada away from coastal population strip).
  - **`# 6 Barmer Basin, Rajasthan` (`54.75 -> EXCL`)**: Temporarily eligible (`54.75`) after the Step 1 water grid fix (`28.33 km` to Luni), then excluded by WorldPop `390.82/km2 > 150/km2`.
  - **`# 5 Bikaner Desert, Rajasthan` (`EXCL -> EXCL`)**: Now also triggers **`major_city_distance_km 23.02 km < 30 km`** (`Bikaner`, `pop 644,406`) and `population_density 324.24/km2 > 150`.
  - **`#34 South Andaman Island` (`EXCL -> EXCL`)**: Now also triggers `population_density 150.35/km2 > 150` alongside `seismic_zone 5`.

- Updated [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md) and [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx) (`npm --prefix frontend run build` clean) so UI limitations and pipeline inventory match the current database state.

### 12. BIS IS 1893:2016 Seismic Zone Vector Ingestion (`extract_seismic_zone.py`)
- **Dataset Sourcing Outcome (Real Vector Polygons Found)**:
  - Found and downloaded pre-digitized official **BIS IS 1893:2016** hazard zones II–V shapefile from **BharAtlas / `data.gov.in`** (`https://data.bharatlas.com/environment/seismic/Seismic_Zones.057103db.shp.zip`, `3,210,307` bytes, GODL-India licence, derived from `yashveeeeeeer/india-geodata`), avoiding the state/district lookup fallback.
  - Built [extract_seismic_zone.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_seismic_zone.py), filtering out `156` `NaN` coastal sliver polygons to load **`17` labeled zone polygons** (`Zones II–V`, `EPSG:4326`) and performing centroid point-in-polygon lookup (`covers`, with `geodesic_nearest` fallback). All **`34/34` cells** resolved directly by `centroid_pip` (`12` cells in Zone `>= 4`).

| ID | Region | Prev Est | BIS IS 1893:2016 Zone | Change / Nuclear (`>=4`) Flag |
|---:|---|---:|---:|---|
| 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt) | 3 | 3 (Zone-III) | — |
| 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi Belt) | 2 | 2 (Zone-II) | — |
| 3 | Himalayan River Valley, HP (Sutlej Basin) | 4 | **5 (Zone-V)** | **Changed (4 → 5)** — still excluded (`>=4`) |
| 4 | Inland Vindhyan Plateau, MP (Panna-Damoh Belt) | 2 | 2 (Zone-II) | — |
| 5 | Bikaner Desert, Rajasthan | 3 | 3 (Zone-III) | — |
| 6 | Barmer Basin, Rajasthan | 3 | 3 (Zone-III) | — |
| 7 | Bhadla-Phalodi Corridor, Rajasthan | 3 | 3 (Zone-III) | — |
| 8 | Great Rann of Kutch (Khavda), Gujarat | 5 | 5 (Zone-V) | — |
| 9 | Spiti Cold Desert, Himachal Pradesh | 4 | 4 (Zone-IV) | — |
| 10 | Kutch Coast (Mandvi-Mundra), Gujarat | 5 | 5 (Zone-V) | — |
| 11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat | 3 | 3 (Zone-III) | — |
| 12 | Konkan Coast (Ratnagiri), Maharashtra | 4 | **3 (Zone-III)** | **NUCLEAR SEISMIC FLIP (4 → 3)**; still excluded by `pop > 150` |
| 13 | Karwar-Goa Coast, Karnataka | 3 | 3 (Zone-III) | — |
| 14 | Malabar Coast (Thrissur-Malappuram), Kerala | 3 | 3 (Zone-III) | — |
| 15 | Ramanathapuram Coast, Tamil Nadu | 2 | 2 (Zone-II) | — |
| 16 | Coromandel Coast (Nagapattinam), Tamil Nadu | 2 | 2 (Zone-II) | — |
| 17 | Krishna-Godavari Coast (Machilipatnam), AP | 3 | 3 (Zone-III) | — |
| 18 | Visakhapatnam-Vizianagaram Coast, AP | 2 | 2 (Zone-II) | — |
| 19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha | 3 | 3 (Zone-III) | — |
| 20 | Upper Bhagirathi Valley (Tehri), Uttarakhand | 4 | 4 (Zone-IV) | — |
| 21 | Alaknanda-Chamoli Valley, Uttarakhand | 5 | 5 (Zone-V) | — |
| 22 | Chenab Valley (Kishtwar), Jammu & Kashmir | 4 | 4 (Zone-IV) | — |
| 23 | Teesta Valley (Mangan, North Sikkim), Sikkim | 4 | 4 (Zone-IV) | — |
| 24 | Subansiri-Siang Valley, Arunachal Pradesh | 5 | 5 (Zone-V) | — |
| 25 | Satara-Koyna Ridgeline, Maharashtra | 4 | 4 (Zone-IV) | — |
| 26 | Vidarbha Plateau (Yavatmal-Wardha), MH | 2 | 2 (Zone-II) | — |
| 27 | Rayalaseema Plateau (Anantapur), AP | 2 | 2 (Zone-II) | — |
| 28 | Chitradurga-Davangere Corridor, Karnataka | 2 | 2 (Zone-II) | — |
| 29 | Telangana Plateau (Nalgonda-Mahabubnagar), TS | 2 | 2 (Zone-II) | — |
| 30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), UP | 4 | 4 (Zone-IV) | — |
| 31 | Bundelkhand-Jhansi Plain, Uttar Pradesh | 2 | 2 (Zone-II) | — |
| 32 | Narmada-Chhindwara Basin, Madhya Pradesh | 3 | 3 (Zone-III) | — |
| 33 | Chhattisgarh Basin (Bilaspur-Korba), CG | 2 | 2 (Zone-II) | — |
| 34 | South Andaman Island (Port Blair Belt), A&N | 5 | 5 (Zone-V) | — |

### 13. OSM Overpass Grid Infrastructure Ingestion (`extract_grid_infra.py`)
- **Mirror Reliability & Targeted Query Strategy**:
  - Public mirror probe showed `overpass-api.de`/`lz4` issuing `/api/status` bans, `overpass.private.coffee`/`osm.hpi.de`/`overpass.kumi.systems` failing with `/opt/osm/db//osm3s_osm_base Unix_Socket::7` or HTML error responses, `overpass.openstreetmap.fr` requiring whitelisting, and `overpass.osm.ch` covering only Switzerland.
  - Built [extract_grid_infra.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_grid_infra.py) using targeted **`34` per-cell queries (`±1.5°` centroid bbox primary, `±3.0°` once if empty)** across `[overpass-api.de, maps.vk.com, maps.mail.ru]` with automatic dead-mirror pruning and cached JSON tiles (`maps.vk.com`: `28`, `overpass-api.de`: `5`, `maps.mail.ru`: `1`). Extracted `way["power"="line"]` (`out skel geom qt`) + `nwr["power"="substation"]` (`out skel center qt`) and computed `7×7` minimum geodesic distances (`34/34` succeeded inside `±1.5°`, `0` expanded to `±3.0°`, `0` unknown; min `0.00 km`, median `0.05 km`, max `2.55 km`).

| ID | Region | Prev Est (km) | OSM Grid Min (km) | Nearest Feature | `±1.5°` Lines / Substations | City Dist (km) |
|---:|---|---:|---:|---|---:|---:|
| 1 | Thar Desert (Jaisalmer-Pokhran Belt) | 28.0 | 0.04 | `power=line` | 1,058 / 210 | 200.2 |
| 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi) | 10.0 | 0.04 | `power=line` | 854 / 512 | 38.4 |
| 3 | Himalayan River Valley (Sutlej Basin) | 18.0 | 0.16 | `power=line` | 1,132 / 422 | 125.5 |
| 4 | Inland Vindhyan Plateau (Panna-Damoh) | 32.0 | 0.04 | `power=line` | 791 / 190 | 136.6 |
| 5 | Bikaner Desert, Rajasthan | 22.0 | 0.14 | `power=line` | 1,064 / 265 | 23.0 |
| 6 | Barmer Basin, Rajasthan | 30.0 | 0.00 | `power=line` | 1,089 / 311 | 170.7 |
| 7 | Bhadla-Phalodi Corridor, Rajasthan | 12.0 | 0.03 | `power=line` | 1,270 / 283 | 130.5 |
| 8 | Great Rann of Kutch (Khavda), Gujarat | 35.0 | 0.15 | `power=line` | 1,940 / 568 | 155.9 |
| 9 | Spiti Cold Desert, Himachal Pradesh | 65.0 | **2.55** | `power=substation` | 406 / 118 | 206.2 |
| 10 | Kutch Coast (Mandvi-Mundra), Gujarat | 14.0 | 0.03 | `power=line` | 2,346 / 763 | 79.1 |
| 11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat | 15.0 | 0.04 | `power=line` | 2,388 / 834 | 86.3 |
| 12 | Konkan Coast (Ratnagiri), Maharashtra | 16.0 | 0.20 | `power=line` | 681 / 385 | 99.8 |
| 13 | Karwar-Goa Coast, Karnataka | 18.0 | 0.14 | `power=line` | 553 / 396 | 111.9 |
| 14 | Malabar Coast (Thrissur-Malappuram), Kerala | 8.0 | 0.10 | `power=line` | 996 / 780 | 62.5 |
| 15 | Ramanathapuram Coast, Tamil Nadu | 18.0 | 0.05 | `power=line` | 1,137 / 509 | 97.3 |
| 16 | Coromandel Coast (Nagapattinam), Tamil Nadu | 14.0 | 0.16 | `power=line` | 808 / 388 | 115.2 |
| 17 | Krishna-Godavari Coast (Machilipatnam), AP | 12.0 | 0.04 | `power=line` | 943 / 347 | 58.0 |
| 18 | Visakhapatnam-Vizianagaram Coast, AP | 10.0 | 0.02 | `power=line` | 599 / 257 | 32.8 |
| 19 | Odisha Coast (Jagatsinghpur-Kendrapara) | 15.0 | 0.24 | `power=line` | 754 / 250 | 64.2 |
| 20 | Upper Bhagirathi Valley (Tehri), Uttarakhand | 14.0 | 0.05 | `power=line` | 993 / 371 | 43.7 |
| 21 | Alaknanda-Chamoli Valley, Uttarakhand | 24.0 | 0.39 | `power=line` | 373 / 174 | 126.8 |
| 22 | Chenab Valley (Kishtwar), J&K | 26.0 | 0.04 | `power=line` | 509 / 279 | 107.5 |
| 23 | Teesta Valley (Mangan, North Sikkim), Sikkim | 28.0 | 0.67 | `power=line` | 544 / 191 | 93.9 |
| 24 | Subansiri-Siang Valley, Arunachal Pradesh | 48.0 | 0.96 | `power=line` | **138 / 125** | 370.7 |
| 25 | Satara-Koyna Ridgeline, Maharashtra | 12.0 | 0.03 | `power=line` | 1,222 / 713 | 99.2 |
| 26 | Vidarbha Plateau (Yavatmal-Wardha), MH | 18.0 | 0.06 | `power=line` | 1,308 / 371 | 93.8 |
| 27 | Rayalaseema Plateau (Anantapur), AP | 14.0 | 0.05 | `power=line` | 1,398 / 689 | 189.0 |
| 28 | Chitradurga-Davangere Corridor, Karnataka | 12.0 | 0.07 | `power=line` | 1,792 / 1,106 | 184.8 |
| 29 | Telangana Plateau (Nalgonda-Mahabubnagar) | 15.0 | 0.00 | `power=line` | 1,639 / 792 | 79.1 |
| 30 | Upper Ganga Plain (Bijnor-Muzaffarnagar) | 10.0 | 0.01 | `power=line` | **3,571 / 1,177** | 59.5 |
| 31 | Bundelkhand-Jhansi Plain, Uttar Pradesh | 16.0 | 0.01 | `power=line` | 949 / 265 | 106.8 |
| 32 | Narmada-Chhindwara Basin, Madhya Pradesh | 24.0 | 1.14 | `power=line` | 1,159 / 355 | 138.1 |
| 33 | Chhattisgarh Basin (Bilaspur-Korba), CG | 8.0 | 0.01 | `power=line` | 1,646 / 353 | 140.8 |
| 34 | South Andaman Island (Port Blair Belt) | 45.0 | **2.47** | `power=line` | **5 / 2** | 1205.3 |

- **OSM Coverage Sanity Check**:
  - Feature counts strongly distinguish urban/industrial grid belts (`#30 Upper Ganga`: `3,571L / 1,177S`, `0.01 km`; `#11 Saurashtra`: `2,388L / 834S`; `#28 Chitradurga`: `1,792L / 1,106S`; `#5 Bikaner`: `1,064L / 265S`, `city=23.0 km`) from genuinely remote valleys and islands (`#34 South Andaman`: `5L / 2S`, `2.47 km`; `#9 Spiti`: `406L / 118S`, `2.55 km` to `power=substation`; `#24 Subansiri-Siang`: `138L / 125S`, `0.96 km`), confirming real OSM transmission coverage rather than global tagging gaps.
  - **Methodological Saturation Note**: Computing the `7×7` minimum distance across a `2,500 km²` cell to **voltage-unfiltered** `power=line` ways causes every cell to fall within `0.00–2.55 km` (`<= 5 km` full-score tier = `20/20` pts Solar/Wind/Nuclear, `15/15` pts Hydro), removing grid differentiation across cells unless filtered to `>= 132 kV / 220 kV` HV corridors or evaluated strictly at substations.

### 14. Final Full Data-Ingestion Scoring Recomputation
- Recomputed via `POST http://localhost:3001/api/score-all-cells` (`{"cells_scored":34,"errors":[]}`), verified `GET /api/best-locations`, and ran `npm --prefix backend run test:scoring` (`136 results across 34 cells`):
  - **Solar Top 3**: `#1 Thar Desert` (`87.51`), `#8 Great Rann of Kutch (Khavda)` (`87.33`), `#7 Bhadla-Phalodi` (`86.63`).
  - **Wind Top 3**: `#27 Rayalaseema` (`71.00`), `#10 Kutch Coast` (`67.78`), `#28 Chitradurga` (`67.70`).
  - **Hydro Top 3**: `#23 Teesta Valley` (`95.29`), `#21 Alaknanda-Chamoli` (`92.36`), `#9 Spiti Cold Desert` (`92.25`).
  - **Nuclear Eligible (`2`)**: `#32 Narmada-Chhindwara Basin` (**`92.53`**), `#26 Vidarbha Plateau` (**`92.00`**).
- Confirmed **zero flat placeholder fields remain** across `cell_parameters`. (`DATA_SOURCES.md` did not exist at repository root, so structured Data Sources & Accuracy Caveats documentation was added in [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md) and synchronized in [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx), verified with `npm --prefix frontend run build` exit `0`.)

```text
id | region_name                                               | ghi  | ws50 | elev | slope | water_km | wtype      | pop_km2 | city_km | seis | lc        | grid_km | border_km | solar | wind  | hydro | nuclear
---+-----------------------------------------------------------+------+------+------+-------+----------+------------+---------+---------+------+-----------+---------+-----------+-------+-------+-------+--------
 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt)           | 5.56 | 5.04 |  157 |  0.40 |   133.55 | null       |    22.0 |   200.2 |    3 | barren    |    0.04 |      71.1 | 87.51 | 57.15 |  EXCL |    EXCL
 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi Belt)           | 5.47 | 5.63 |   39 |  0.29 |     0.57 | coastal    |   362.4 |    38.4 |    2 | grassland |    0.04 |    1904.1 | 82.26 | 60.98 |  EXCL |    EXCL
 3 | Himalayan River Valley, Himachal Pradesh (Sutlej Basin)   | 4.78 | 2.50 | 1928 | 19.19 |     0.05 | freshwater |    89.9 |   125.5 |    5 | forest    |    0.16 |      87.0 | 40.04 | 31.93 | 82.76 |    EXCL
 4 | Inland Vindhyan Plateau, Madhya Pradesh (Panna-Damoh Belt)| 5.14 | 4.42 |  309 |  0.34 |     2.16 | freshwater |   172.0 |   136.6 |    2 | cropland  |    0.04 |     427.2 | 75.88 | 52.70 | 37.80 |    EXCL
 5 | Bikaner Desert, Rajasthan                                 | 5.36 | 4.63 |  204 |  0.34 |   106.55 | null       |   324.2 |    23.0 |    3 | barren    |    0.14 |      96.3 | 84.77 | 53.87 |  EXCL |    EXCL
 6 | Barmer Basin, Rajasthan                                   | 5.58 | 5.35 |  190 |  0.80 |    28.33 | freshwater |   390.8 |   170.7 |    3 | scrub     |    0.00 |      75.4 | 83.76 | 60.83 |  EXCL |    EXCL
 7 | Bhadla-Phalodi Corridor, Rajasthan                        | 5.50 | 4.79 |  182 |  0.34 |   158.41 | null       |    42.7 |   130.5 |    3 | barren    |    0.03 |      50.2 | 86.63 | 55.09 |  EXCL |    EXCL
 8 | Great Rann of Kutch (Khavda), Gujarat                     | 5.55 | 5.90 |   38 |  1.60 |    73.19 | null       |    18.1 |   155.9 |    5 | barren    |    0.15 |      34.7 | 87.33 | 63.67 |  EXCL |    EXCL
 9 | Spiti Cold Desert, Himachal Pradesh                       | 5.18 | 3.57 | 3606 | 23.80 |     0.03 | freshwater |     2.4 |   206.2 |    4 | barren    |    2.55 |      38.3 | 62.44 | 34.25 | 92.25 |    EXCL
10 | Kutch Coast (Mandvi-Mundra), Gujarat                      | 5.61 | 6.32 |   33 |  0.29 |     0.03 | coastal    |   209.6 |    79.1 |    5 | scrub     |    0.03 |     139.3 | 84.08 | 67.78 |  EXCL |    EXCL
11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat              | 5.57 | 6.30 |   10 |  0.34 |     0.16 | coastal    |   188.7 |    86.3 |    3 | cropland  |    0.04 |     239.5 | 81.54 | 66.43 |  EXCL |    EXCL
12 | Konkan Coast (Ratnagiri), Maharashtra                     | 5.22 | 5.68 |  118 |  1.37 |     0.66 | coastal    |   255.4 |    99.8 |    3 | forest    |    0.20 |     844.8 | 65.87 | 51.62 |  EXCL |    EXCL
13 | Karwar-Goa Coast, Karnataka                               | 5.16 | 3.17 |    9 |  3.03 |     0.21 | coastal    |   158.9 |   111.9 |    3 | forest    |    0.14 |    1094.1 | 63.58 | 32.91 |  EXCL |    EXCL
14 | Malabar Coast (Thrissur-Malappuram), Kerala               | 5.23 | 3.63 |   17 |  0.92 |     0.68 | coastal    |  1508.1 |    62.5 |    3 | forest    |    0.10 |    1593.7 | 66.05 | 33.05 |  EXCL |    EXCL
15 | Ramanathapuram Coast, Tamil Nadu                          | 5.56 | 6.11 |   10 |  0.17 |     0.07 | coastal    |   440.6 |    97.3 |    2 | grassland |    0.05 |    1749.5 | 83.49 | 65.28 |  EXCL |    EXCL
16 | Coromandel Coast (Nagapattinam), Tamil Nadu               | 5.40 | 6.22 |   10 |  0.34 |     0.10 | freshwater |   659.1 |   115.2 |    2 | cropland  |    0.16 |    1563.1 | 79.28 | 65.63 | 50.00 |    EXCL
17 | Krishna-Godavari Coast (Machilipatnam), Andhra Pradesh    | 5.12 | 5.72 |    8 |  0.11 |     0.20 | coastal    |   450.9 |    58.0 |    3 | cropland  |    0.04 |    1037.3 | 75.58 | 60.59 |  EXCL |    EXCL
18 | Visakhapatnam-Vizianagaram Coast, Andhra Pradesh          | 5.06 | 5.44 |   19 |  0.46 |     0.10 | coastal    |   520.5 |    32.8 |    2 | forest    |    0.02 |     719.2 | 63.83 | 47.48 |  EXCL |    EXCL
19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha           | 4.88 | 4.76 |    4 |  0.34 |     0.08 | coastal    |   832.3 |    64.2 |    3 | cropland  |    0.24 |     318.7 | 72.42 | 50.92 |  EXCL |    EXCL
20 | Upper Bhagirathi Valley (Tehri), Uttarakhand              | 4.96 | 2.38 |  755 |  9.87 |     0.19 | freshwater |   187.7 |    43.7 |    4 | forest    |    0.05 |     102.7 | 50.37 | 38.00 | 63.46 |    EXCL
21 | Alaknanda-Chamoli Valley, Uttarakhand                     | 4.63 | 2.28 | 1328 | 37.85 |     0.04 | freshwater |   120.6 |   126.8 |    5 | forest    |    0.39 |      63.5 | 38.09 | 36.93 | 92.36 |    EXCL
22 | Chenab Valley (Kishtwar), Jammu & Kashmir                 | 4.57 | 2.21 | 1892 | 22.59 |     0.10 | freshwater |   141.4 |   107.5 |    4 | forest    |    0.04 |     115.7 | 37.23 | 32.23 | 86.77 |    EXCL
23 | Teesta Valley (Mangan, North Sikkim), Sikkim              | 3.73 | 2.47 | 1814 | 29.81 |     0.06 | freshwater |    85.6 |    93.9 |    4 | forest    |    0.67 |      18.9 | 26.11 | 32.88 | 95.29 |    EXCL
24 | Subansiri-Siang Valley, Arunachal Pradesh                 | 3.50 | 2.33 |  621 | 19.90 |     0.15 | freshwater |    31.4 |   370.7 |    5 | forest    |    0.96 |     114.1 | 23.06 | 38.00 | 75.13 |    EXCL
25 | Satara-Koyna Ridgeline, Maharashtra                       | 5.23 | 5.32 | 1026 | 16.07 |     0.22 | freshwater |   358.5 |    99.2 |    4 | cropland  |    0.03 |     810.2 | 57.02 | 61.70 | 72.98 |    EXCL
26 | Vidarbha Plateau (Yavatmal-Wardha), Maharashtra           | 5.23 | 4.77 |  298 |  1.03 |     0.16 | freshwater |   148.2 |    93.8 |    2 | cropland  |    0.06 |     878.8 | 77.09 | 56.17 | 50.64 |   92.00
27 | Rayalaseema Plateau (Anantapur), Andhra Pradesh           | 5.43 | 6.25 |  348 |  0.29 |     0.27 | freshwater |   377.0 |   189.0 |    2 | cropland  |    0.05 |    1275.1 | 79.68 | 71.00 | 50.97 |    EXCL
28 | Chitradurga-Davangere Corridor, Karnataka                 | 5.39 | 5.92 |  756 |  1.37 |     7.24 | freshwater |   359.2 |   184.8 |    2 | cropland  |    0.07 |    1255.2 | 79.17 | 67.70 |  EXCL |    EXCL
29 | Telangana Plateau (Nalgonda-Mahabubnagar), Telangana      | 5.30 | 5.40 |  312 |  0.57 |     4.36 | freshwater |   176.5 |    79.1 |    2 | cropland  |    0.00 |    1171.2 | 78.06 | 62.50 | 20.71 |    EXCL
30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), Uttar Pradesh   | 4.78 | 4.19 |  233 |  0.17 |     0.20 | freshwater |   783.2 |    59.5 |    4 | forest    |    0.01 |     189.5 | 60.00 | 38.73 | 50.22 |    EXCL
31 | Bundelkhand-Jhansi Plain, Uttar Pradesh                   | 5.09 | 4.41 |  203 |  0.23 |     0.01 | freshwater |   594.5 |   106.8 |    2 | cropland  |    0.01 |     383.4 | 75.16 | 50.90 | 50.02 |    EXCL
32 | Narmada-Chhindwara Basin, Madhya Pradesh                  | 5.20 | 4.78 |  947 |  1.55 |     0.00 | freshwater |   104.3 |   138.1 |    3 | grassland |    1.14 |     670.6 | 78.60 | 57.05 | 54.87 |   92.53
33 | Chhattisgarh Basin (Bilaspur-Korba), Chhattisgarh         | 5.12 | 4.11 |  292 |  0.46 |     0.14 | freshwater |   308.8 |   140.8 |    2 | cropland  |    0.01 |     569.1 | 75.58 | 49.46 | 50.60 |    EXCL
34 | South Andaman Island (Port Blair Belt), Andaman & Nicobar | 5.00 | 6.05 |   22 |  1.20 |     0.05 | coastal    |   150.4 |  1205.3 |    5 | forest    |    2.47 |    1144.2 | 63.01 | 53.64 |  EXCL |    EXCL
```

- [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md) (`## Data Sources & Accuracy Caveats`) and [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx) verified aligned; no `DATA_SOURCES.md` file at root.

### 15. Shared Geospatial Refactor & Live FastAPI Microservice (`/data-pipeline-py/service`)
- **Shared-Logic Refactor (Zero Batch/Live Drift)**:
  - [geo_utils.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/geo_utils.py): Added `build_50km_cell_bounds(center_lat, center_lon)` using the exact `cos(lat)` meridian scaling from `seed.js` / `generate-grid-points.js`, shared alongside `DEFAULT_GRID_N = 7`, `build_cell_sample_points()`, `geodesic_nearest()`, and `geodesic_min_grid_distance()`.
  - [extract_land_cover.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_land_cover.py): Extracted `resolve_land_cover_mode()` and `extract_land_cover_for_cell()` (`7×7` ESA WorldCover COG mode with offshore water exclusion + GDAL HTTP timeout/cache bounds).
  - [extract_water.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_water.py): Extracted `load_water_layers()` and `compute_water_for_cell()` (`7×7` min vs Natural Earth coastline/rivers/lakes + 533 OSM India rivers).
  - [extract_borders.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_borders.py): Extracted `load_india_borders()` and `compute_border_for_point()`.
  - [extract_population.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_population.py): Extracted `summarize_population_samples()` and `compute_population_for_cell()` (`7×7` WorldPop mean excluding `-99999.0` nodata).
  - [extract_city_distance.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_city_distance.py): Extracted `compute_city_distance_for_point()` reusing `load_indian_major_cities()` and `nearest_city()`.
  - [extract_seismic_zone.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_seismic_zone.py): Extracted `compute_seismic_zone_for_point()` reusing `load_seismic_zones()` (`centroid_pip` + `geodesic_nearest` fallback).
  - [extract_grid_infra.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_grid_infra.py): Extracted `compute_grid_infra_from_gdf()` and `query_live_overpass_grid()` (short `7.5 s` budget over `±0.35°` bbox with per-mirror timeout slicing across Overpass mirrors, returning `null` + `"unavailable"` on timeout/failure).
  - [live_apis.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/live_apis.py): Created shared live clients `fetch_nasa_power_point()` (`WS50M` + fallback `ALLSKY_SFC_SW_DWN`) and `fetch_elevation_and_slope()` (`OpenTopoData srtm30m` 5-point cardinal 1 km slope) matching `/data-pipeline/fetch-nasa-power.js` & `/data-pipeline/fetch-elevation.js`; solar GHI reuses `fetch_gsa_ghi_daily()` from [extract_solar_wind.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_solar_wind.py).
- **Always-On FastAPI Container (`scoring-service`)**:
  - Added [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py) (`GET /health`, `POST /score-point`), added `fastapi` & `uvicorn` to [requirements.txt](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/requirements.txt), and added the always-on `scoring-service` on port `8000` in [docker-compose.yml](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/docker-compose.yml) (preloading Natural Earth, OSM India rivers, GeoNames cities, BIS seismic polygons, and WorldPop path in `3.34 s` startup; querying all 10 extractors concurrently via `ThreadPoolExecutor` with per-field `"live_api"`, `"live_api_fallback"`, `"live_computed"`, or `"unavailable"` provenance).

### 16. Node Backend `POST /api/score-point` & Missing-Parameter Policy
- Added `POST /api/score-point` in [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js) (validates `lat`/`lon`, calls Python `scoring-service` at `PYTHON_SERVICE_URL` defaulting to `http://127.0.0.1:8000` with `45 s` timeout, runs existing `scoreAll()` across `solar.js`, `wind.js`, `hydro.js`, `nuclear.js`, and returns `parameters`, `provenance`, `unavailable_parameters`, `missing_parameter_policy`, `scores`, `ranked_scores`, `timing`, and `details`).
- **Missing-Parameter Policy (`conservative_zero`, documented in [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md))**: Updated `scoreLandCover()` in [helpers.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/helpers.js) so `null`/`""`/`"unavailable"` returns `0` (matching numeric `scaleLinear` / `scaleInverse`). All non-excluded unavailable soft parameters contribute `0` pts without weight renormalization (and `npm --prefix backend run test:scoring` verified 0 change across all 34 seeded cells).
- **Windows Docker Networking Note**: Initial `localhost:8000` calls from Node hung `30 s` until switching default `PYTHON_SERVICE_URL` in [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js) and [.env.example](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/.env.example) to IPv4 loopback `http://127.0.0.1:8000`.

### 17. End-to-End Live Point Verification & Timings (`POST /api/score-point`)
Tested 3 real-world unseeded locations (verified outside all 34 seeded polygons via `GET /api/cells/locate -> 404`) plus a parity check against Seeded Cell #32's centroid:

| Location | `(lat, lon)` | Wall / Py ms | Key Live Parameters | `solar` | `wind` | `hydro` | `nuclear` | Unavailable (`0` pts) |
|---|---|---:|---|---:|---:|---:|---:|---|
| **Punjab Plains** (Ludhiana-Moga) | `30.80, 75.35` | `11,200 ms` / `11,167 ms` | GHI `4.79`, WS50 `3.84`, Elev `227 m`, Slope `0.17°`, Water `0.24 km` (`Sutlej River`), Pop `502.6/km²`, City `49.8 km` (`Ludhiana`), Zone `3`, `cropland` (`45/49`), Border `73.2 km` | `51.22` | `27.22` | `35.18` | `EXCL` (`pop > 150`) | `grid_infra_distance_km` (`Overpass` timeout `8,079 ms`) |
| **Kerala Interior** (Idukki High Range) | `9.85, 77.05` | `12,072 ms` / `12,068 ms` | GHI `4.99`, WS50 `3.05`, Elev `864 m`, Slope `4.0°`, Water `0.45 km` (`Periyar`), Pop `281.6/km²`, City `86.9 km` (`Kanayannur`), Zone `3`, `forest` (`39/49`), Border `1,725.6 km` | `39.81` | `18.00` | **`41.83`** | `EXCL` (`pop > 150`) | `grid_infra_distance_km` (`Overpass` timeout `7,990 ms`) |
| **Central India** (Vidisha-Sagar MP) | `23.85, 77.95` | `7,288 ms` / `7,282 ms` | GHI `5.16`, WS50 `4.83`, Elev `409 m`, Slope `0.34°`, Water `0.03 km` (`Betwa`), Pop `238.2/km²`, City `86.4 km` (`Bhopal`), Zone `2`, `cropland` (`42/49`), Border `580.2 km` | **`56.11`** | `36.80` | `36.36` | `EXCL` (`pop > 150`) | `grid_infra_distance_km` (`Overpass` timeout `7,275 ms`) |
| **Parity: Cell #32** (`Narmada-Chhindwara`) | `22.30, 78.80` (`ST_Y/X`) | `11,751 ms` | Exact match on all 11 available parameters (`solar=5.1951`, `wind=4.78`, `elev=947`, `slope=1.55`, `water=0`, `pop=104.34`, `city=138.05`, `seis=3`, `grassland`, `border=670.58`) | `58.60` (`DB 78.60`) | `37.05` (`DB 57.05`) | `39.87` (`DB 54.87`) | **`72.53`** (`DB 92.53`) | `grid_infra_distance_km` (`-20`/`-15` pts exact parity delta) |

- **Honest Latency & Reliability Assessment**:
  1. **Total Response Time (`7.3 – 12.1 s`) hovers near/over the 10 s UX threshold** whenever a request hits cold ESA WorldCover tiles or slow Overpass queries.
  2. **Bottleneck A — Cold ESA WorldCover `/vsicurl/` (`5.33 – 12.06 s` cold vs `0.23 – 0.28 s` warm)**: Opening `3°×3°` 10 m COGs remotely over AWS `eu-central-1` dominates cold latency; **fix**: pre-build/cache an India land-cover COG or downsampled `100 m` GeoTIFF locally inside `/app/data/worldcover/` (matching WorldPop's `31–57 ms` local reads).
  3. **Bottleneck B — Live Overpass (`7.27 – 8.08 s` timeout, 4/4 unavailable)**: Live Overpass mirrors (`maps.vk.com`, `overpass-api.de`, `maps.mail.ru`) consistently exhausted the `7.5 s` budget on India bboxes, penalizing every live point by `-20` / `-15` pts; **fix**: ingest India's OSM `power=line`/`power=substation` once via Geofabrik `india-latest.osm.pbf` (`osmium`) into a local GeoPackage or PostGIS table with GiST index (`< 10 ms` lookup, zero timeout risk).

### 18. Mode 1 Live Location Search, 50 km Confirmation Flow & Full-India Scoring UI
- **Files Created / Updated**:
  - [backend/src/routes/api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js): Added `GET /api/geocode/search` and `GET /api/geocode/reverse` relaying OpenStreetMap Nominatim with a genuine descriptive `User-Agent` header (`PowerSite/1.0 ...`), `AbortSignal` timeouts (`10 s`), Indian-subcontinent country scoping (`in,np,bt,bd,lk,pk`), and a shared serialized `>= 1,100 ms` throttle queue across both endpoints. Relaying through Node was chosen over direct browser `fetch()` because the WHATWG Fetch standard treats `User-Agent` as a forbidden header and strips custom values in Chromium.
  - [frontend/src/utils/spatialUtils.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/utils/spatialUtils.js): Added `build50kmBoxBounds(lat, lon)` (identical `25 / 111.32` & `cos(lat)` bounds math used by backend `grid_cells` and live `scoring-service`), `boundsFromCellBounds()`, `formatCacheKey()`, `PARAMETER_METADATA` (source names & clickable links matching [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md)), `DISPLAY_PARAMETER_KEYS`, and `normalizeLiveScoreResult()`.
  - [frontend/src/api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/api.js): Added `scheduleGeocodeTask()` (`>= 1,100 ms` client-side pacing with `AbortSignal` support), `searchLocations()`, `reverseGeocodePoint()`, and `scorePointLive()`.
  - [frontend/src/pages/ExplorePage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/ExplorePage.jsx) & [App.css](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/App.css):
    - **Location Search Bar**: Mode 1 (`By Location`) renders a search input (`650 ms` debounce + explicit Submit/Escape handling), autocomplete result dropdown, and `"Search by OpenStreetMap Nominatim"` attribution link.
    - **Pre-Analysis Confirmation Step**: Both search selections and direct map clicks call `/api/geocode/reverse`, draw the centered dashed `~50 km × 50 km` `<Rectangle>` + pin on Leaflet (without invoking `/api/score-point` yet), and show `"You selected: [reverse-geocoded place name] ([lat], [lon])"` with **Confirm & Analyze** and **Choose a different location**.
    - **Live Loading & Session Cache**: Clicking **Confirm & Analyze** checks an in-memory React ref `Map` (`liveCacheRef`, intentionally not persisted to `localStorage` so fresh reloads compute fresh satellite/API values) keyed by `${lat.toFixed(3)},${lon.toFixed(3)}`. Cache misses call `POST /api/score-point` while showing an elapsed-seconds timer (`"Analyzing real satellite and government data for this location..."`).
    - **Unified Panel & Unavailable Data Handling**: Both seeded cell clicks and live point results share `<ScoreBreakdownList>` and `<SiteParametersList>` with clickable source-attribution links. Whenever `unavailable_parameters` includes a factor (e.g., `grid_infra_distance_km` from Overpass timeout), the UI displays `"data unavailable for this location"` instead of `0 pts` or a blank field.

- **Verified Mode 1 API / Geocoding / Timing Tests** (executed live against Docker `db` + `scoring-service`, Express backend `:3001`, and upstream OpenStreetMap Nominatim; `npm --prefix frontend run build` built cleanly in `644 ms`, `node -c backend/src/routes/api.js` passed, `npm --prefix backend run test:scoring` passed `136/136`):
  1. **Place-Name Search Flow (`"Nagpur"`, outside 34 seeded cells)**:
     - `GET /api/geocode/search?q=Nagpur&limit=3` -> HTTP `200` in **`705 ms`**: top hit `"Nagpur, Nagpur Urban Taluka, Nagpur, Maharashtra, India"` (`21.1498134, 79.0820556`).
     - `GET /api/geocode/reverse?lat=21.1498134&lon=79.0820556` -> HTTP `200` in **`689 ms`**: `"Vasantrao Naik Government Institute of Arts and Social Sciences, NH53, Ramdaspeth, Nagpur, Nagpur Urban Taluka, Nagpur, Maharashtra, 440001, India"`.
     - `POST /api/score-point` (`Confirm & Analyze`) -> HTTP `200` in **`13,784 ms` client / `13,647.4 ms` backend** (`python_service_ms: 13,632.9 ms`, `node_overhead_ms: 14.5 ms`; bottleneck: cold `land_cover_type` COG `13,629.9 ms`, Overpass `grid_infra_distance_km` timed out at `6,849.2 ms` -> `"unavailable"`):
       - **Solar**: **`55.79`** (`solar_irradiance: 21.79`, `slope: 20`, `grid_infra_distance_km: 0 -> "data unavailable for this location"`, `land_cover_type: 14`)
       - **Hydro**: **`35.79`** (`water_distance_km: 35`, `slope: 0`, `elevation: 0.79`, `grid_infra_distance_km: "data unavailable for this location"`)
       - **Wind**: **`34.40`** (`wind_speed: 5.9`, `elevation: 15`, `grid_infra_distance_km: "data unavailable for this location"`, `land_cover_type: 13.5`)
       - **Nuclear**: **`EXCLUDED (0)`** (`major_city_distance_km 0.49 km < 30 km minimum; population_density 1472.62/km2 > 150/km2 limit`)
       - Key parameters: GHI `5.1342`, WS50 `4.59`, Elev `321 m`, Slope `1.03°`, Water `0.11 km` (`freshwater`), Pop `1472.62/km²`, City `0.49 km`, Zone `2`, `cropland`, Border `793.62 km`.
       - Geometry check: `build50kmBoxBounds(21.1498134, 79.0820556)` matches backend `cell_bounds` (`20.925235..21.374391`, `78.841258..79.322854`) to `10⁻⁶°`.
  2. **Direct Map-Click Flow (unseeded central/west India point `(23.1765, 75.7885)`, Ujjain corridor)**:
     - `GET /api/geocode/reverse?lat=23.1765&lon=75.7885` -> HTTP `200` in **`264 ms`**: `"Devas - Ujjain Highway, Freeganj, Ujjain, Ujjain NagarTahsil, Ujjain, Madhya Pradesh, 456001, India"`.
     - `POST /api/score-point` -> HTTP `200` in **`9,048 ms` client / `9,045.5 ms` backend** (`python_service_ms: 9,042.4 ms`, `node_overhead_ms: 3.1 ms`; `land_cover_type` `9,039.1 ms`, Overpass `"unavailable"` after `2,109.7 ms`):
       - **Solar**: **`57.23`** | **Wind**: **`43.70`** | **Hydro**: **`36.93`** | **Nuclear**: **`EXCLUDED (0)`** (`major_city_distance_km 1.4 km < 30 km minimum; population_density 462.91/km2 > 150/km2 limit`).
  3. **Input Validation & Verification Note**:
     - `GET /api/geocode/search?q=a` -> HTTP `400`; `GET /api/geocode/reverse?lat=999&lon=79` -> HTTP `400`.
     - **Automated Chrome Verification Blocked (`DevToolsActivePort` ENOENT)**: Automated Chrome UI inspection via `chrome_devtools` could not connect because Chrome remote debugging was not active on this machine; end-to-end API, geocoding, geometry, build, and `spatialUtils` logic passed directly, while visual UI check in Chrome awaits opening `http://localhost:5173/explore?mode=location` interactively.

### 19. Local OSM Grid Infrastructure & Local ESA WorldCover Ingestion (Zero Live/Seeded Divergence)
Eliminated both remaining sources of live-vs-seeded divergence and high latency — live OSM Overpass timeouts (`grid_infra_distance_km = null`, `-20`/`-15` pts) and cold remote `/vsicurl/` ESA WorldCover COG reads (`9–13.6 s`) — by pre-ingesting local India datasets shared identically across both batch scripts and `scoring-service`:

1. **Step 1 — Local India OSM Power Infrastructure (`grid_infrastructure` + GiST Index)**:
   - Downloaded Geofabrik `india-latest.osm.pbf` (`india-261215.osm.pbf`, **`1,644.0 MB`**, MD5 verified `f3ccb8e6682aa976afc92f272b285ee3`) into `/app/data/osm/india-latest.osm.pbf` via 8-stream resumable downloader [download_osm_pbf.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/download_osm_pbf.py).
   - Added migration [004_create_grid_infrastructure.sql](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/db/migrations/004_create_grid_infrastructure.sql) and schema table `grid_infrastructure` (`osm_id`, `feature_kind`, `geom GEOMETRY(Geometry, 4326)` with `idx_grid_infrastructure_geom` GiST index) + DB env wiring for `scoring-service` in [docker-compose.yml](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/docker-compose.yml) and `osmium` in [requirements.txt](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/requirements.txt).
   - Built bounded-memory 3-pass extractor [ingest_osm_grid.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/ingest_osm_grid.py) using `osmium` (`< 400 MB` RAM, `592.1 s`, `skipped=0`), ingesting **`63,250` features**: **`46,073` `power=line` ways** + **`17,177` `power=substation` nodes/polygons/relations**.
   - Refactored [extract_grid_infra.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_grid_infra.py) and [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py) to call one shared local entrypoint `extract_grid_infra_for_cell()` -> `compute_grid_infra_from_gdf()` querying PostGIS `grid_infrastructure` via GiST bbox (`±0.5°` expanding to `1.5°`/`3.0°`/`10.0°` + KNN fallback). Removed all live Overpass HTTP queries and fallback code completely.

2. **Step 2 — Local Merged India ESA WorldCover Raster (`india_worldcover_40m.tif`)**:
   - Benchmark across the 67 India-intersecting tiles measured `5,047.6 MB` (`4.93 GB`) at native 10 m resolution (~58 min on this link) vs ESA's native COG overview `-ovr 1` (~40 m) at **`563.8 MB`** merged into a single tiled DEFLATE GeoTIFF with internal nearest overviews (`/app/data/worldcover/india_worldcover_40m.tif`) via [build_local_worldcover.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/build_local_worldcover.py) (`608.1 s`). Chose the local 40 m merged GeoTIFF for compact storage, zero `/vsicurl/` network risk, `< 90 ms` point sampling, and `32/34` (`94.1%`) exact match with native 10 m modes (including Cell #32 unchanged as `grassland`).
   - Refactored [extract_land_cover.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_land_cover.py) and [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py) so both batch and live invoke the same local `extract_land_cover_from_src()` helper reading `/app/data/worldcover/india_worldcover_40m.tif` with zero remote `/vsicurl/` fallback.

3. **Step 3 — Batch Recomputation & Comparison (`34/34` Cells)**:
   - `extract_grid_infra.py` (`34/34` cells in `< 2 s`): **`32/34` cells identical (`0.00 km` delta)** to previous Overpass values (`min=0.00 km`, `median=0.05 km`, `max=2.54 km`, Cell #32 unchanged at **`1.14 km`**). Only `#9 Spiti` (`2.55 -> 2.54 km`) and `#12 Konkan` (`0.20 -> 0.18 km`) shifted by `10–20 m` because local PostGIS preserves substation polygon boundaries instead of Overpass point centers (zero score change).
   - `extract_land_cover.py` (`34/34` cells in `< 1 s`): **`32/34` unchanged**; 2 coastal cells shifted at 40 m `-ovr 1` (`#10 Kutch Coast`: `'scrub' -> 'cropland'`, `solar 84.08 -> 82.08`, `wind 67.78 -> 67.03`; `#15 Ramanathapuram Coast`: `'grassland' -> 'forest'`, `solar 83.49 -> 70.49`, `wind 65.28 -> 54.03`). Cell #32 (`Narmada-Chhindwara Basin`) remained **`grassland` (`21/49`)**.
   - Recomputed all 34 seeded cells via `POST /api/score-all-cells` (`{"cells_scored":34,"errors":[]}`, `141 ms`) and verified `npm --prefix backend run test:scoring` (`136/136`).

4. **Step 4 — Critical Parity Test PASS (Cell #32: Live vs Seeded DB)**:
   - Note on coordinate clarification: Cell #32 (`Narmada-Chhindwara Basin`) has PostGIS centroid `(lat=22.45, lon=78.85)` (`GET /api/cells/32/scores`). An earlier summary typo `(22.30, 78.80)` (~17 km SW of centroid) was also checked and returned `77.81 solar, 57.05 wind, 55.22 hydro, EXCL nuclear` (`pop=161.3/km²` in its shifted 50 km box, `1,255.8 ms`).
   - Calling `POST /api/score-point` on Cell #32's exact DB centroid **`(22.45, 78.85)`** completed in **`1,226.2 ms` (`1.23 s`)** with **zero unavailable parameters (`[]`)** and **100.00% bit-for-bit exact parity** across all 12 parameters and all 4 scores:
     - **Parameters**: `solar_irradiance=5.1951`, `wind_speed=4.78`, `elevation=947`, `slope=1.55`, `water_distance_km=0`, `water_type='freshwater'`, `population_density=104.34`, `major_city_distance_km=138.05`, `seismic_zone=3`, `land_cover_type='grassland'`, **`grid_infra_distance_km=1.14` (`"live_computed"`)**, `border_distance_km=670.58`.
     - **Scores (Live === Seeded DB)**: **Solar `78.60`** (`DB 78.60`), **Wind `57.05`** (`DB 57.05`), **Hydro `54.87`** (`DB 54.87`), **Nuclear `92.53`** (`DB 92.53`).

5. **Step 5 — Re-Tested Live Locations & Timings (All 5 < 2.5 s, Zero Unavailable Parameters)**:
   Compared to previous timings (`7.3 – 13.8 s` with `grid_infra_distance_km` always `"unavailable"`), every tested location now completes in **`0.94 – 2.42 s`** with `grid_infra_distance_km` (`56 – 85 ms`) and `land_cover_type` (`46 – 85 ms`) locally computed:

| Location | `(lat, lon)` | Prev Time | **New Time (Backend Py)** | Grid / LC `step_ms` | `grid_km` (`provenance`) | `land_cover` | `solar` | `wind` | `hydro` | `nuclear` | Unavailable |
|---|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---|
| **Parity: Cell #32** (`Narmada-Chhindwara`) | `22.45, 78.85` | `11,751 ms` | **`1,226.2 ms`** (`1.23 s`) | `89.9` / `78.1 ms` | `1.14` (`live_computed`) | `grassland` | **`78.60`** | **`57.05`** | **`54.87`** | **`92.53`** | `none` |
| **Punjab Plains** (Ludhiana-Moga) | `30.80, 75.35` | `11,200 ms` | **`2,281.4 ms`** (`2.28 s`) | `70.4` / `85.2 ms` | `0.00` (`live_computed`) | `cropland` | `71.22` (`+20`) | `47.22` (`+20`) | `50.18` (`+15`) | `EXCL` (`pop 502.56 > 150`) | `none` |
| **Kerala Interior** (Idukki High Range) | `9.85, 77.05` | `12,072 ms` | **`1,639.0 ms`** (`1.64 s`) | `56.0` / `52.7 ms` | `0.16` (`live_computed`) | `forest` | `59.81` (`+20`) | `38.00` (`+20`) | `56.83` (`+15`) | `EXCL` (`pop 281.6 > 150`) | `none` |
| **Central India MP** (Vidisha-Sagar) | `23.85, 77.95` | `7,288 ms` | **`938.7 ms`** (`0.94 s`) | `69.9` / `59.8 ms` | `0.04` (`live_computed`) | `cropland` | `76.11` (`+20`) | `56.80` (`+20`) | `51.36` (`+15`) | `EXCL` (`pop 238.19 > 150`) | `none` |
| **Nagpur City** | `21.149813, 79.082056` | `13,647 ms` | **`963.4 ms`** (`0.96 s`) | `69.4` / `52.8 ms` | `0.02` (`live_computed`) | `cropland` | `75.79` (`+20`) | `54.40` (`+20`) | `50.79` (`+15`) | `EXCL` (`city 0.49km; pop 1472.62`) | `none` |
| **Ujjain Map-Click Point** | `23.1765, 75.7885` | `9,046 ms` | **`2,420.9 ms`** (`2.42 s`) | `59.6` / `46.4 ms` | `0.01` (`live_computed`) | `cropland` | `77.23` (`+20`) | `63.70` (`+20`) | `51.93` (`+15`) | `EXCL` (`city 1.4km; pop 462.91`) | `none` |

- **Live / Seeded Consistency Guarantee**: Because both the batch ingestion scripts and the always-on FastAPI `scoring-service` execute the exact same Python functions (`extract_grid_infra_for_cell`, `extract_land_cover_from_src`, `compute_water_for_cell`, `compute_population_for_cell`, `compute_city_distance_for_point`, `compute_seismic_zone_for_point`, `compute_border_for_point`), read the exact same local datasets (`grid_infrastructure` PostGIS table and `/app/data/worldcover/india_worldcover_40m.tif`), and feed identical Node scoring functions (`scoreAll`), **live (`Mode 1`) and seeded (`Mode 2`) scores are guaranteed strictly consistent across India.**

### 20. Local CGIAR SRTM v4.1 (90 m) Ingestion — Eliminating Live OpenTopoData Timeout Variance
Eliminated the last source of `~10–11 s` latency spikes (`api.opentopodata.org` timing out at `10.0 s` on first attempt before succeeding on retry) by caching SRTM elevation for all of India locally and removing the OpenTopoData HTTP dependency completely:

1. **Step 1 — SRTM Source Selection & Storage ([build_local_srtm.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/build_local_srtm.py))**:
   - Benchmarked two unauthenticated open SRTM sources across India:
     - AWS Open Data `skadi` 30 m (`1°×1°` `.hgt.gz`): `427` tiles covering India `+0.15°` = **`3,796.3 MB` (`3.71 GB`)** compressed download (~10 GB uncompressed).
     - **CGIAR-CSI SRTM v4.1 90 m** (`3 arc-sec` void-filled NASA SRTM, `5°×5°` tiles at `https://srtm.csi.cgiar.org/wp-content/uploads/files/srtm_5x5/TIFF/`): **`32` tiles (`757.4 MB` zipped -> `2.51 MB/s`)** -> merged cleanly via `gdalbuildvrt` + `gdal_translate` (`DEFLATE`, `PREDICTOR=2`, `512×512` tiled Int16 with `nodata=-32768` + `gdaladdo` overviews) into **`/app/data/srtm/india_srtm_90m.tif` (`804.8 MB`, `42,000 × 42,000` px)** in `185.9 s`.
   - **Tradeoff Choice**: Chose CGIAR-CSI SRTM v4.1 90 m (`804.8 MB`) for a compact local footprint (comparable to `india_worldcover_40m.tif` `563.8 MB` vs `3.71 GB` raw 30 m download) while maintaining `11×` finer pixel sampling than our `1 km` cardinal gradient span.

2. **Step 2 — Shared Local Extractor & OpenTopoData Removal ([extract_elevation.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_elevation.py), [live_apis.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/live_apis.py), [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py))**:
   - Added shared `extract_elevation_from_src(src, lat, lon)` and `extract_elevation_and_slope_for_point(lat, lon, raster_path)` computing center elevation + max `±1 km` N/S/E/W gradient slope (`nodata=-32768` coastal pixels guarded via `is_valid_elevation()`). Both batch `extract_elevation.py main()` and `service/app.py` call `extract_elevation_from_src()`.
   - Canonicalized `(lat, lon)` to `6` decimals (`~0.11 m`) inside `extract_elevation_from_src()` after diagnosing an IEEE-754 pixel-boundary edge at exact `0.05°` intervals (`78.85` vs PostGIS centroid `78.85000000000001` falling on opposite sides of SRTM column `16620.0`).
   - Removed `OPENTOPODATA_URL`, `OFFSET_KM`, and `fetch_elevation_and_slope()` (plus retry/timeout HTTP logic) completely from [live_apis.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/live_apis.py); updated `service/app.py` to preload `india_srtm_90m.tif` (`startup_ms: 2328.9`) and report `provenance = "live_computed"` for `elevation` & `slope` (also updated attributions in [spatialUtils.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/utils/spatialUtils.js), [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx), and [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md)).

3. **Step 3 — 34-Cell Before/After Comparison (OpenTopoData SRTM30m -> Local CGIAR SRTM90m) & Recompute**:
   - Ran `extract_elevation.py` (`34/34` cells) and `POST /api/score-all-cells` (`{"cells_scored":34,"errors":[]}`, `190 ms`). **`26/34` cells match within `0–6 m` and `0.00–0.56°`**; larger deltas (`*` flagged) occur exclusively in steep narrow Himalayan gorges (`90 m` smoothing peaks/valleys vs `30 m`) or coastal strip transitions:

| ID | Region | Prev Elev (30m) | Local SRTM (90m) | Δ Elev | Prev Slope (30m) | Local Slope (90m) | Δ Slope / Note |
|---:|---|---:|---:|---:|---:|---:|---|
| 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran Belt) | 157 m | 158 m | +1 m | 0.40° | 0.23° | -0.17° |
| 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi Belt) | 39 m | 39 m | 0 m | 0.29° | 0.23° | -0.06° |
| 3 | Himalayan River Valley, Himachal Pradesh (Sutlej) | 1928 m | 1924 m | -4 m | 19.19° | 17.85° | **-1.34° (steep gorge)** |
| 4 | Inland Vindhyan Plateau, MP (Panna-Damoh Belt) | 309 m | 305 m | -4 m | 0.34° | 0.29° | -0.05° |
| 5 | Bikaner Desert, Rajasthan | 204 m | 206 m | +2 m | 0.34° | 0.46° | +0.12° |
| 6 | Barmer Basin, Rajasthan | 190 m | 191 m | +1 m | 0.80° | 0.74° | -0.06° |
| 7 | Bhadla-Phalodi Corridor, Rajasthan | 182 m | 181 m | -1 m | 0.34° | 0.23° | -0.11° |
| 8 | Great Rann of Kutch (Khavda), Gujarat | 38 m | 37 m | -1 m | 1.60° | 1.32° | -0.28° |
| 9 | Spiti Cold Desert, Himachal Pradesh | 3606 m | 3602 m | -4 m | 23.80° | 22.93° | -0.87° |
| 10 | Kutch Coast (Mandvi-Mundra), Gujarat | 33 m | 32 m | -1 m | 0.29° | 0.29° | 0.00° |
| 11 | Saurashtra Coast (Dwarka-Porbandar), Gujarat | 10 m | 9 m | -1 m | 0.34° | 0.11° | -0.23° |
| 12 | Konkan Coast (Ratnagiri), Maharashtra | 118 m | 121 m | +3 m | 1.37° | 0.97° | -0.40° |
| 13 | Karwar-Goa Coast, Karnataka | 9 m | 8 m | -1 m | 3.03° | 4.52° | **+1.49° (coastal hill edge)** |
| 14 | Malabar Coast (Thrissur-Malappuram), Kerala | 17 m | 9 m | -8 m | 0.92° | 1.66° | +0.74° |
| 15 | Ramanathapuram Coast, Tamil Nadu | 10 m | 10 m | 0 m | 0.17° | 0.11° | -0.06° |
| 16 | Coromandel Coast (Nagapattinam), Tamil Nadu | 10 m | 6 m | -4 m | 0.34° | 0.11° | -0.23° |
| 17 | Krishna-Godavari Coast (Machilipatnam), AP | 8 m | 8 m | 0 m | 0.11° | 0.11° | 0.00° |
| 18 | Visakhapatnam-Vizianagaram Coast, AP | 19 m | 21 m | +2 m | 0.46° | 0.52° | +0.06° |
| 19 | Odisha Coast (Jagatsinghpur-Kendrapara), Odisha | 4 m | 3 m | -1 m | 0.34° | 0.06° | -0.28° |
| 20 | Upper Bhagirathi Valley (Tehri), Uttarakhand | 755 m | 792 m | **+37 m** | 9.87° | 8.36° | **-1.51° (steep valley)** |
| 21 | Alaknanda-Chamoli Valley, Uttarakhand | 1328 m | 1246 m | **-82 m** | 37.85° | 35.94° | **-1.91° (deep canyon)** |
| 22 | Chenab Valley (Kishtwar), Jammu & Kashmir | 1892 m | 1889 m | -3 m | 22.59° | 23.61° | **+1.02° (steep gorge)** |
| 23 | Teesta Valley (Mangan, North Sikkim), Sikkim | 1814 m | 1747 m | **-67 m** | 29.81° | 30.20° | +0.39° |
| 24 | Subansiri-Siang Valley, Arunachal Pradesh | 621 m | 579 m | **-42 m** | 19.90° | 20.00° | +0.10° |
| 25 | Satara-Koyna Ridgeline, Maharashtra | 1026 m | 1027 m | +1 m | 16.07° | 16.17° | +0.10° |
| 26 | Vidarbha Plateau (Yavatmal-Wardha), Maharashtra | 298 m | 295 m | -3 m | 1.03° | 0.92° | -0.11° |
| 27 | Rayalaseema Plateau (Anantapur), AP | 348 m | 349 m | +1 m | 0.29° | 0.29° | 0.00° |
| 28 | Chitradurga-Davangere Corridor, Karnataka | 756 m | 761 m | +5 m | 1.37° | 1.78° | +0.41° |
| 29 | Telangana Plateau (Nalgonda-Mahabubnagar), TS | 312 m | 311 m | -1 m | 0.57° | 0.46° | -0.11° |
| 30 | Upper Ganga Plain (Bijnor-Muzaffarnagar), UP | 233 m | 233 m | 0 m | 0.17° | 0.11° | -0.06° |
| 31 | Bundelkhand-Jhansi Plain, Uttar Pradesh | 203 m | 203 m | 0 m | 0.23° | 0.23° | 0.00° |
| 32 | Narmada-Chhindwara Basin, Madhya Pradesh | 947 m | 948 m | +1 m | 1.55° | 2.23° | +0.68° |
| 33 | Chhattisgarh Basin (Bilaspur-Korba), CG | 292 m | 294 m | +2 m | 0.46° | 0.34° | -0.12° |
| 34 | South Andaman Island (Port Blair Belt), A&N | 22 m | 26 m | +4 m | 1.20° | 1.37° | +0.17° |

4. **Step 4 — 2× Consistency Verification Across All 5 Previously-Flaky Locations (`max = 1,626.1 ms`, ALL 10 runs `< 2.5 s`)**:

| Location | `(lat, lon)` | Run 1 `total_ms` (`elev_slope`) | Run 2 `total_ms` (`elev_slope`) | `elev` / `slope` | `solar` | `wind` | `hydro` | `nuclear` |
|---|---|---:|---:|---|---:|---:|---:|---:|
| **Cell #32 Parity** (`Narmada-Chhindwara`) | `22.45, 78.85` | **`1,626.1 ms`** (`83.0 ms`) | **`1,007.4 ms`** (`54.4 ms`) | `948 m` / `2.23°` | **`78.25`** (DB `78.25`) | **`57.05`** (DB `57.05`) | **`55.17`** (DB `55.17`) | **`92.29`** (DB `92.29`) |
| **Kerala Interior** (`Idukki High Range`) | `9.85, 77.05` | **`1,047.2 ms`** (`47.4 ms`) | **`1,021.8 ms`** (`44.7 ms`) | `866 m` / `4.35°` | `59.27` | `38.00` | `57.28` | `EXCL` |
| **Central India MP** (`Vidisha-Sagar`) | `23.85, 77.95` | **`1,051.9 ms`** (`45.0 ms`) | **`990.2 ms`** (`44.8 ms`) | `409 m` / `0.34°` | `76.11` | `56.80` | `51.36` | `EXCL` |
| **Nagpur City** | `21.149813, 79.082056` | **`627.3 ms`** (`44.7 ms`) | **`1,091.6 ms`** (`53.9 ms`) | `323 m` / `1.15°` | `75.79` | `54.40` | `50.80` | `EXCL` |
| **Ujjain Map-Click Point** | `23.1765, 75.7885` | **`1,005.4 ms`** (`44.2 ms`) | **`1,484.7 ms`** (`53.2 ms`) | `494 m` / `0.40°` | `77.23` | `63.70` | `51.92` | `EXCL` |

5. **Step 5 — External Dependency Audit Summary (`POST /api/score-point`)**:
   - **100% Local (Zero External HTTP Calls)**: `elevation`, `slope` (`/app/data/srtm/india_srtm_90m.tif`), `grid_infra_distance_km` (PostGIS `grid_infrastructure`), `land_cover_type` (`/app/data/worldcover/india_worldcover_40m.tif`), `water_distance_km` & `water_type` (`/app/data/vectors/`), `population_density` (`WorldPop`), `major_city_distance_km` (`GeoNames`), `seismic_zone` (`BIS IS 1893:2016`), and `border_distance_km` (`/app/data/vectors/`) — **10 of 12 `cell_parameters` columns** (covering all 9 non-solar/wind geospatial factors).
   - **External HTTP Point APIs Only (Fast)**: Only `solar_irradiance` (`Global Solar Atlas LTA API`, `0.6–1.6 s`) and `wind_speed` (`NASA POWER WS50M` + irradiance fallback, `0.6–1.5 s`) remain remote HTTP calls during `POST /api/score-point` (alongside `/api/geocode/*` OpenStreetMap Nominatim for Mode 1 search/reverse-geocoding). Live latency variance from OpenTopoData is **fully solved (`0.63 – 1.63 s` consistent)**.

### 21. Part A — Grid Infrastructure HV Voltage Filtering & 7×7 Mean Differentiation
Eliminated the `0.00–2.54 km` saturation on `grid_infra_distance_km` across both batch extraction and live `/api/score-point`:
1. **Schema Migration & Voltage Re-Ingestion ([005_add_voltage_kv_to_grid_infrastructure.sql](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/db/migrations/005_add_voltage_kv_to_grid_infrastructure.sql), [schema.sql](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/db/schema.sql), [ingest_osm_grid.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/ingest_osm_grid.py))**:
   - Added nullable `voltage_kv DOUBLE PRECISION` + `idx_grid_infrastructure_kind_voltage` via `npm --prefix backend run db:migrate`.
   - Updated `ingest_osm_grid.py` (`parse_voltage_kv()`) to parse OSM `voltage` tags on `power=line` ways (`"132000;220000"` -> max `220.0 kV`, unit-suffixed `"132 kV"` -> `132.0`, `"0"`/empty -> `None`). Re-ingested `63,250` features (`548.1 s`, `0` skipped): **`46,073` `power=line` ways** (**`43,456` / `94.32%`** parsed `voltage_kv`, only `2,617` / `5.68%` missing/zero including `32` tagged `'0'`, and **`31,892` / `69.22%`** qualifying at **`>= 132 kV`**) + **`17,177` `power=substation`** features. Top parsed voltages: `220 kV` (`11,142`), `400 kV` (`10,260`), `132 kV` (`8,806`), `66 kV` (`7,368`), `110 kV` (`2,745`), `None` (`2,617`), `765 kV` (`1,438`), `11 kV` (`1,283`). Because `94.32%` of lines are voltage-tagged, OSM voltage metadata in India is well-populated and required no low-confidence untagged fallback.
2. **Shared Extractor Fix (`min` -> `7×7` mean + `>= 132 kV` primary / `power=substation` fallback)**:
   - Diagnostic test across all 34 cells revealed that even after filtering `power=line` strictly to `voltage_kv >= 132`, retaining `7×7` **minimum** across 2,500 km² still kept all 34 cells within `0.00–3.42 km` (`32/34` HV lines `0.00–1.23 km`; `#9 Spiti` and `#34 Andaman` substation fallbacks at `2.54 km` & `3.42 km`), leaving **`0/34`** cells with score changes.
   - Refactored [geo_utils.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/geo_utils.py) (shared `_project_grid_distances_aeqd()` + new `geodesic_mean_grid_distance()` alongside `geodesic_min_grid_distance()` used by `extract_water.py`), [extract_grid_infra.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_grid_infra.py) (`compute_grid_infra_from_gdf()`, `query_local_grid_infra_gdf()`, `query_nearest_knn_fallback()`), and [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py) so BOTH batch and live compute **`7×7` arithmetic mean geodesic distance** to `power=line (voltage_kv >= 132)` when a qualifying line lies within `25.0 km`, falling back to `power=substation` otherwise.
3. **Batch Before/After Differentiation (`34/34` Recomputed, `22/34` Differentiated Scores) & Exact Live Parity**:
   - `grid_infra_distance_km` now ranges **`1.29–25.37 km`** (`median = 8.56 km`, `2` substation fallbacks at `#9 Spiti` & `#34 Andaman`), dropping `22/34` cells (`64.7%`) from the saturated `20/20` tier (`#26 Vidarbha Plateau` `92.00` overtakes `#32 Narmada-Chhindwara` `92.29 -> 89.83` for #1 Nuclear):

```text
id | region_name                               | old_km | new_km | mode                | solar(old->new) | wind(old->new) | hydro(old->new) | nuclear(old->new)
---+-------------------------------------------+--------+--------+---------------------+-----------------+----------------+-----------------+------------------
 1 | Thar Desert, Rajasthan (Jaisalmer-Pokhran)|   0.04 |   4.28 | hv_line_132kv_plus  | 87.51 -> 87.51  | 57.17 -> 57.17 |  EXCL ->  EXCL  |  EXCL ->  EXCL
 2 | Coastal Tamil Nadu (Muppandal-Thoothukudi)|   0.04 |   6.00 | hv_line_132kv_plus  | 82.26 -> 82.05  | 60.98 -> 60.77 |  EXCL ->  EXCL  |  EXCL ->  EXCL
 3 | Himalayan River Valley, HP (Sutlej Basin) |   0.16 |   9.70 | hv_line_132kv_plus  | 40.04 -> 39.05  | 31.97 -> 30.98 | 81.05 -> 80.31  |  EXCL ->  EXCL
 4 | Inland Vindhyan Plateau, MP (Panna-Damoh) |   0.04 |  11.13 | hv_line_132kv_plus  | 75.88 -> 74.59  | 52.70 -> 51.41 | 37.77 -> 36.80  |  EXCL ->  EXCL
 5 | Bikaner Desert, Rajasthan                 |   0.14 |   1.89 | hv_line_132kv_plus  | 84.77 -> 84.77  | 53.91 -> 53.91 |  EXCL ->  EXCL  |  EXCL ->  EXCL
 6 | Barmer Basin, Rajasthan                   |   0.00 |   3.81 | hv_line_132kv_plus  | 83.76 -> 83.76  | 60.84 -> 60.84 |  EXCL ->  EXCL  |  EXCL ->  EXCL
 7 | Bhadla-Phalodi Corridor, Rajasthan        |   0.03 |   3.15 | hv_line_132kv_plus  | 86.63 -> 86.63  | 55.07 -> 55.07 |  EXCL ->  EXCL  |  EXCL ->  EXCL
 8 | Great Rann of Kutch (Khavda), Gujarat     |   0.15 |  10.05 | hv_line_132kv_plus  | 87.33 -> 86.27  | 63.65 -> 62.59 |  EXCL ->  EXCL  |  EXCL ->  EXCL
 9 | Spiti Cold Desert, Himachal Pradesh       |   2.54 |  25.37 | substation_fallback | 62.44 -> 58.15  | 34.25 -> 29.96 | 91.16 -> 87.94  |  EXCL ->  EXCL
10 | Kutch Coast (Mandvi-Mundra), Gujarat      |   0.03 |   6.15 | hv_line_132kv_plus  | 82.08 -> 81.84  | 67.01 -> 66.77 |  EXCL ->  EXCL  |  EXCL ->  EXCL
11 | Saurashtra Coast (Dwarka-Porbandar), GJ   |   0.04 |   8.56 | hv_line_132kv_plus  | 81.54 -> 80.79  | 66.41 -> 65.66 |  EXCL ->  EXCL  |  EXCL ->  EXCL
12 | Konkan Coast (Ratnagiri), Maharashtra     |   0.18 |   8.51 | hv_line_132kv_plus  | 65.87 -> 65.13  | 51.67 -> 50.93 |  EXCL ->  EXCL  |  EXCL ->  EXCL
13 | Karwar-Goa Coast, Karnataka               |   0.14 |  11.45 | hv_line_132kv_plus  | 61.28 -> 59.92  | 32.89 -> 31.53 |  EXCL ->  EXCL  |  EXCL ->  EXCL
14 | Malabar Coast (Thrissur-Malappuram), KL   |   0.10 |  13.12 | hv_line_132kv_plus  | 66.05 -> 64.34  | 32.91 -> 31.20 |  EXCL ->  EXCL  |  EXCL ->  EXCL
15 | Ramanathapuram Coast, Tamil Nadu          |   0.05 |   9.44 | hv_line_132kv_plus  | 70.49 -> 69.56  | 54.03 -> 53.10 |  EXCL ->  EXCL  |  EXCL ->  EXCL
16 | Coromandel Coast (Nagapattinam), TN       |   0.16 |  10.28 | hv_line_132kv_plus  | 79.28 -> 78.17  | 65.56 -> 64.45 | 50.00 -> 49.17  |  EXCL ->  EXCL
17 | Krishna-Godavari Coast (Machilipatnam),AP |   0.04 |  14.91 | hv_line_132kv_plus  | 75.58 -> 73.49  | 60.59 -> 58.50 |  EXCL ->  EXCL  |  EXCL ->  EXCL
18 | Visakhapatnam-Vizianagaram Coast, AP      |   0.02 |   7.94 | hv_line_132kv_plus  | 63.83 -> 63.21  | 47.52 -> 46.90 |  EXCL ->  EXCL  |  EXCL ->  EXCL
19 | Odisha Coast (Jagatsinghpur-Kendrapara)   |   0.24 |  11.83 | hv_line_132kv_plus  | 72.42 -> 70.98  | 50.90 -> 49.46 |  EXCL ->  EXCL  |  EXCL ->  EXCL
20 | Upper Bhagirathi Valley (Tehri), UK       |   0.05 |   4.97 | hv_line_132kv_plus  | 52.70 -> 52.70  | 38.00 -> 38.00 | 61.81 -> 61.81  |  EXCL ->  EXCL
21 | Alaknanda-Chamoli Valley, Uttarakhand     |   0.39 |  10.56 | hv_line_132kv_plus  | 38.09 -> 36.92  | 37.62 -> 36.45 | 91.82 -> 90.94  |  EXCL ->  EXCL
22 | Chenab Valley (Kishtwar), J&K             |   0.04 |  13.38 | hv_line_132kv_plus  | 37.23 -> 35.47  | 32.26 -> 30.50 | 88.03 -> 86.71  |  EXCL ->  EXCL
23 | Teesta Valley (Mangan, North Sikkim)      |   0.67 |  16.15 | hv_line_132kv_plus  | 26.11 -> 23.76  | 33.44 -> 31.09 | 95.09 -> 93.33  |  EXCL ->  EXCL
24 | Subansiri-Siang Valley, Arunachal Pradesh |   0.96 |  13.17 | hv_line_132kv_plus  | 23.06 -> 21.34  | 38.00 -> 36.28 | 74.97 -> 73.68  |  EXCL ->  EXCL
25 | Satara-Koyna Ridgeline, Maharashtra       |   0.03 |   5.36 | hv_line_132kv_plus  | 57.02 -> 56.94  | 61.70 -> 61.62 | 73.10 -> 73.04  |  EXCL ->  EXCL
26 | Vidarbha Plateau (Yavatmal-Wardha), MH    |   0.06 |   3.26 | hv_line_132kv_plus  | 77.09 -> 77.09  | 56.11 -> 56.11 | 50.62 -> 50.62  | 92.00 -> 92.00
27 | Rayalaseema Plateau (Anantapur), AP       |   0.05 |   3.09 | hv_line_132kv_plus  | 79.68 -> 79.68  | 71.00 -> 71.00 | 50.97 -> 50.97  |  EXCL ->  EXCL
28 | Chitradurga-Davangere Corridor, KA        |   0.07 |   3.42 | hv_line_132kv_plus  | 79.17 -> 79.17  | 67.70 -> 67.70 |  EXCL ->  EXCL  |  EXCL ->  EXCL
29 | Telangana Plateau (Nalgonda-Mahabubnagar) |   0.00 |   3.16 | hv_line_132kv_plus  | 78.06 -> 78.06  | 62.50 -> 62.50 | 20.70 -> 20.70  |  EXCL ->  EXCL
30 | Upper Ganga Plain (Bijnor-Muzaffarnagar)  |   0.01 |   3.60 | hv_line_132kv_plus  | 60.00 -> 60.00  | 38.73 -> 38.73 | 50.22 -> 50.22  |  EXCL ->  EXCL
31 | Bundelkhand-Jhansi Plain, UP              |   0.01 |   4.77 | hv_line_132kv_plus  | 75.16 -> 75.16  | 50.90 -> 50.90 | 50.02 -> 50.02  |  EXCL ->  EXCL
32 | Narmada-Chhindwara Basin, Madhya Pradesh  |   1.14 |  16.69 | hv_line_132kv_plus  | 78.25 -> 75.79  | 57.05 -> 54.59 | 55.17 -> 53.32  | 92.29 -> 89.83
33 | Chhattisgarh Basin (Bilaspur-Korba), CG   |   0.01 |   1.29 | hv_line_132kv_plus  | 75.58 -> 75.58  | 49.50 -> 49.50 | 50.61 -> 50.61  |  EXCL ->  EXCL
34 | South Andaman Island (Port Blair Belt)    |   2.47 |  16.80 | substation_fallback | 63.01 -> 60.53  | 53.71 -> 51.23 |  EXCL ->  EXCL  |  EXCL ->  EXCL
```

   - **Batch === Live Shared Parity Verified (post-restart)**:
     - Cell #32 (`22.45, 78.85`, `hv_line_132kv_plus`, `16.69 km`, `grid_ms = 122.7`, `1,628.8 ms`): Live `75.79 / 54.59 / 53.32 / 89.83` === Seeded `75.79 / 54.59 / 53.32 / 89.83`.
     - Cell #9 Spiti (`32.25, 78.05`, `substation_fallback`, `25.37 km`, `grid_ms = 55.0`, `1,059.4 ms`): Live `58.15 / 29.96 / 87.94 / EXCL` === Seeded `58.15 / 29.96 / 87.94 / EXCL`.

### 22. Part B — WRI Historical Plant Calibration (`1,201` Real Indian Plants via `POST /api/score-point`)
- **Dataset Ingestion ([ingest_historical_plants.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/ingest_historical_plants.py))**: Downloaded **WRI Global Power Plant Database** (`11.42 MB`), filtered `country == 'IND'` (`1,589` total plants), loaded **`1,201`** modeled plants (`851` `solar` [`25,549.1 MW`], `233` `hydro` [`45,561.5 MW`], `108` `wind` [`3,647.2 MW`], `9` `nuclear` [`8,780.0 MW`]; `245` with `commissioning_year`), and skipped `388` thermal/biomass plants (`253` Coal, `68` Gas, `50` Biomass, `17` Oil).
- **Blind Validation Execution ([calibrate-historical-plants.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline/calibrate-historical-plants.js))**: Evaluated every plant in `historical_plants` via `POST http://127.0.0.1:3001/api/score-point` (`4m 33s` at concurrency `4`, `0` errors; `min = 417.8 ms`, `median = 856.7 ms`, `p95 = 1,120.3 ms`, `max = 5,649.5 ms`), saving the full `1,201`-row table (`name`, `plant_type`, `score`, `excluded`, `exclusion_reason`, breakdowns) in [calibration_results_full.csv](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/calibration_results_full.csv).
  - *External API Rate-Limit Note*: NASA POWER (`wind_speed`) imposed an IP rolling-window `429` block after ~722 queries (`100%` of Nuclear, Wind, Hydro and first `372` Solar received live `wind_speed`; last `479` Solar queries received `wind_speed = unavailable`). Because `solar.js` uses `solar_irradiance` (Global Solar Atlas succeeded **`1,201 / 1,201`**), `slope`, `grid_infra_distance_km`, and `land_cover_type`, target scores across all `1,201` plants had **0 distortion**. Only **`1`** plant (`#509 KUNDANKULAM` CEA row) hit `elevation/slope = unavailable` due to an erroneous offshore Arabian Sea coordinate in WRI.

- **Summary Statistics (`1,201` Real Indian Plants)**:

| Plant Type | Real Plants (`n`) | Capacity (`MW`) | Eligible (Not Excluded) | Excluded | Mean (All) | Mean (Eligible) | Median (Eligible) | Min..Max (Eligible) | Utility (`>=50 MW`) Mean |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| **Solar** | `851` | `25,549.1` | **`851 / 851` (`100.0%`)** | `0` | `78.16` | `78.16` | `78.47` | `49.58 .. 88.63` | `79.26` (`n=177`) |
| **Wind** | `108` | `3,647.2` | **`108 / 108` (`100.0%`)** | `0` | `60.85` | `60.85` | `62.63` | `36.78 .. 72.40` | `62.20` (`n=25`) |
| **Hydro** | `233` | `45,561.5` | **`210 / 233` (`90.1%`)** | `23` | `56.07` | `62.21` | `58.52` | `21.14 .. 94.99` | `63.47` elig / `57.00` all |
| **Nuclear** | `9` | `8,780.0` | **`1 / 9` (`11.1%`)** | `8` | `8.94` | `80.42` | `80.42` | `80.42 .. 80.42` | `80.42` elig (`KAIGA`) |
| **All Combined** | **`1,201`** | **`83,537.8`** | **`1,170 / 1,201` (`97.4%`)** | **`31`** | **`71.80`** | **`73.70`** | — | `21.14 .. 94.99` | — |

- **Complete Table — All `9` Nuclear Plants in WRI India Dataset**:

| Plant Name | Capacity (MW) | Score | Excluded | Primary Exclusion / Key Parameters (`pop/km²`, `city_km`, `seis`, `water_km`, `grid_km`, `lc`) |
|---|---:|---:|:---:|---|
| **KAIGA** | `880` | **`80.42`** | **`n`** | Eligible! `pop=123.45`, `city=91.87`, `seis=3`, `water=0.12 (freshwater)`, `grid=7.74`, `lc=forest` (`1/20` pts) |
| **R.A.P.S.** | `1,080` | `0` | `y` | `pop=187.09 > 150` (`city=40.70`, `seis=2`, `water=0.00 freshwater`, `grid=2.94`, `grassland`) |
| **DAE RAJASTHAN** | `100` | `0` | `y` | Duplicate RAPS coordinates `(24.875, 75.619)`: `pop=187.09 > 150` |
| **TARAPUR** | `1,400` | `0` | `y` | `pop=859.53 > 150` (`city=44.22`, `seis=3`, `water=0.15 coastal`, `grid=9.52`, `forest`) |
| **KAKRAPARA** | `440` | `0` | `y` | `pop=557.20 > 150` (`city=54.05`, `seis=3`, `water=0.05 freshwater`, `grid=2.91`, `forest`) |
| **M.A.P.P.** | `440` | `0` | `y` | `pop=908.74 > 150` (`city=59.77`, `seis=2`, `water=0.36 freshwater`, `grid=9.16`, `cropland`) |
| **Kudankulam** (IAEA) | `2,000` | `0` | `y` | `pop=517.47 > 150` (`city=61.85`, `seis=2`, `water=0.19 coastal`, `grid=11.50`, `forest`) |
| **N.A.P.S** (Narora) | `440` | `0` | `y` | `seismic_zone 4 >= 4` **AND** `pop=895.45 > 150` (`city=44.79`, `water=0.19 freshwater`, `grid=2.16`) |
| **KUNDANKULAM** (CEA) | `2,000` | `0` | `y` | Duplicate CEA row with mangled offshore ocean coords `(8.1691, 77.1327)`: `pop=1743.14 > 150` (`elev/slope` `nodata`) |

- **Representative Validation Highlights & Worst Outliers Across Solar, Wind, Hydro** *(full `1,201`-row table in [calibration_results_full.csv](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/calibration_results_full.csv))*:

| Plant Name | Type | MW | Score | Excluded | Key Drivers / Investigation Note |
|---|---|---:|---:|:---:|---|
| `Abhijeet` / `Lathi` / `That` / `Pokhran Seamless` | `solar` | `1–50` | **`87.64–88.63`** | `n` | Top validation: Jaisalmer/Pokhran Thar desert utility corridor (`slope=20`, `grid=20`, `barren=20`) |
| `Mulshi Solar Power Plant` *(Worst Solar)* | `solar` | `3.0` | **`49.58`** | `n` | Small captive installation in forested steep Sahyadri hills (`slope 11.42°` -> `5.11/20`, `forest` `3/20`) |
| `Delhi DEL II` | `solar` | `5.7` | **`56.21`** | `n` | Urban airport/NCR load-center brownfield (`urban` -> `0/20` land cover, lower GHI `4.72`) |
| `Garacharma` / `Manarchak` | `solar` | `5.0` | **`57.11 / 58.17`** | `n` | Island/NE energy-security & diesel-replacement sites (`forest` `3/20`; Andaman `grid 16.69 km`) |
| `Anabura` / `Arasinagundi` / `Thimmapuram 200MW` | `wind` | `13.2–200` | **`71.00–72.40`** | `n` | Top Wind: Chitradurga & Anantapur Deccan ridgelines |
| `Weizzmann Forex Idukki` / `Theni` / `iEnergy` / `Powerica` | `wind` | `3.6–24` | **`36.78–37.79`** | `n` | **Data flaw revealed**: NASA POWER `50 km` grid reports `ws=3.89 m/s` (`0/50` pts at `<= 4.0` cutoff), smearing high-velocity Kambam/Ramakkalmedu mountain pass winds + `forest` mode |
| `Kottathara Village Wind Farm` | `wind` | `3.0` | **`42.45`** | `n` | Palakkad Gap narrow corridor penalized by `50 km` `forest` mode (`3/15`) and `ws=4.65 m/s` |
| `ALLAIN DUHANGAN` / `PARBATI-III` / `KARCHAM WANGTOO` / `NATHPA JHAKRI` | `hydro` | `192–1,500` | **`92.62–94.99`** | `n` | Top Hydro: steep Himalayan glacier/river gorges (`water=35`, `slope=35`, `elev=8.5–11.5`) |
| `KUNDAH I-V` (`555 MW`), `RANGANADI` (`405 MW`), `UPPER KOLAB` (`320 MW`), `KOPILI` (`200 MW`), `UMIAM I-IV` (`96 MW`), `KARBI LANGPI` (`100 MW`), `DOYANG` (`75 MW`), `TANAKPUR`, `MACHKUND`, `TILLAYA` | `hydro` | `4–555` | `0` | **`y` (17)** | **Water dataset gap**: `ecthiender/rivers-of-india` only has `533` OSM `relation` rivers; misses un-relationed hill rivers, boundary rivers (`Sharda`), and dam reservoirs (`13.6–41.9 km` to nearest relation) |
| `KUTTIADI` (`125 MW`), `KUTTIYADI Add ext` (`100 MW`), `KODAYAR-I&II` (`100 MW`), `SERVALAR` (`20 MW`), `CHEMBUKADAVU`, `URUMI` | `hydro` | `3.75–125` | `0` | **`y` (6)** | **Coastal vs river logic flaw**: When a minor Kerala/Western Ghats stream is omitted from relations, the nearby Arabian Sea coastline (`0.73–18.89 km`) beats the nearest mapped river relation (`6.8–39.2 km`), flipping `water_type='coastal'` |
| `SURYA` (`6 MW`), `PARE` (`110 MW`), `BHIRA TAIL RACE`, `MAHI BAJAJ`, `UKAI LBC`, `PENNA AHOBELAM` | `hydro` | `5–140` | **`21.14–49.36`** | `n` | **Model scope insight**: Canal drops (`Ukai LBC`), irrigation-storage plains dams (`Mahi Bajaj`), and tail-race plants have flat slopes (`< 2°` -> `0/35` pts) & rely on discharge (`m³/s`) + concrete head walls rather than natural alpine slope |

### 23. Nuclear 10 km Local Population Density Refinement & Historical Re-Calibration
Implemented and tested the tighter `~10 km × 10 km` centered WorldPop population exclusion check for Nuclear siting without modifying the existing `50 km` `population_density` calculation:
1. **Shared Extractor, Migration & Exclusion Update**:
   - Added `build_box_bounds()` & `build_10km_cell_bounds()` in [geo_utils.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/geo_utils.py) and `compute_local_population_density_for_point()` in [extract_population.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_population.py) (`7×7` interior sampling inside `~10 km × 10 km`, sharing `sample_population_points()` and `summarize_population_samples()`, keeping `50 km` `compute_population_for_cell()` completely unchanged).
   - Added nullable `population_density_local_10km` (`DOUBLE PRECISION`) via [006_add_population_density_local_10km.sql](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/db/migrations/006_add_population_density_local_10km.sql), [schema.sql](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/db/schema.sql), [db.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/db.py), [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py), [persist.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/persist.js), [test-scoring.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/test-scoring.js), [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js), and [spatialUtils.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/utils/spatialUtils.js).
   - Updated [nuclear.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/nuclear.js) to reject `population_density_local_10km > 150` (and `population_density_local_10km === null` so offshore nodata points cannot bypass population checks).
2. **34 Seeded Cells Recomputed (`2 -> 3` Nuclear-Eligible Cells)**:
   - Re-ran `extract_population.py` (`34/34` populated cleanly; `population_density` `50 km` means 100% unchanged) and `POST /api/score-all-cells` (`{"cells_scored":34,"errors":[]}`):
   - **`#29 Telangana Plateau (Nalgonda-Mahabubnagar)` FLIPPED `EXCL -> 89.89` (#2 Nuclear overall)**: `pop_50km = 176.52 > 150` dropped to **`pop_10km = 136.93 <= 150`** (`city = 79.1 km`, `seis = 2`, `water = 4.36 km freshwater`, `grid = 3.16 km`, `cropland`).
   - **`#5 Bikaner Desert`**: `pop_50km = 324.24` -> `pop_10km = 18.88 <= 150` (removed its population exclusion flag; still excluded by `city = 23.02 km < 30` and `water = 106.55 km`).
   - **`#26 Vidarbha Plateau`** (`148.23 -> 140.61/km²`, **`92.00` #1 Nuclear**) and **`#32 Narmada-Chhindwara`** (`104.34 -> 82.15/km²`, **`89.83` #3 Nuclear**) stayed eligible cleanly; `#21 Chamoli` (`120.60 -> 283.30`) & `#22 Chenab` (`141.36 -> 281.05`) added local population exclusion alongside existing `seismic_zone >= 4`.
3. **9-Plant Nuclear Calibration Re-Run (Before `50 km` vs After `10 km` — Honest Negative Finding)**:
   - Re-ran `calibrate-historical-plants.js --types nuclear` (`0` errors, `min = 750.2 ms`, `median = 1,105.3 ms`, `max = 1,400.6 ms`):
   - **Nuclear Statistics Before -> After**:
     - `50 km > 150`: **`1 / 9` (`11.1%`)** eligible (**`KAIGA` `80.42`**; mean all = **`8.94`**, mean elig = **`80.42`**).
     - `10 km > 150`: **`0 / 9` (`0.0%`)** eligible (mean all = **`0.00`**, mean elig = `n/a`; combined `1,201`-plant totals updated to **`1,169 / 1,201` [`97.3%`]** eligible, mean `71.73` all / `73.70` eligible in [calibration_results_full.csv](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/calibration_results_full.csv)).

| Nuclear Plant | MW | Before (`50 km > 150`) | After (`10 km > 150`) | `pop50` -> `pop10` (`/km²`) | `1 km` Center Pixel / Root Cause Audit |
|---|---:|---:|---:|---:|---|
| **KAIGA** | `880` | **`80.42` (`PASS`)** | `0` (`EXCL`) | `123.45` -> **`160.96`** | `ctr = 2,450.9/km²` (`min=9.6`, `p25=36.7`) — Mallapur DAE township/complex spike sits inside the central `10 km` box, lifting mean above `150` while `50 km` forest hinterland diluted it to `123.45` |
| **R.A.P.S.** | `1,080` | `0` (`EXCL`) | `0` (`EXCL`) | `187.09` -> **`312.45`** | `ctr = 2,446.4/km²` (`min=4.4`, `p25=105.6`) — Rawatbhata colony core inside `10 km` concentrates urban density |
| **DAE RAJASTHAN** | `100` | `0` (`EXCL`) | `0` (`EXCL`) | `187.09` -> **`312.45`** | Duplicate RAPS coordinates `(24.8747, 75.6189)` |
| **Kudankulam** (IAEA) | `2,000` | `0` (`EXCL`) | `0` (`EXCL`) | `517.47` -> **`702.69`** | `ctr = 2,297.7/km²` (`10 km min = 227.7/km²`) — dense coastal corridor (`> 200/km²` everywhere in `10 km`) |
| **KAKRAPARA** | `440` | `0` (`EXCL`) | `0` (`EXCL`) | `557.20` -> **`983.21`** | `ctr = 6,608.8/km²` (`10 km min = 198.0/km²`) — complex/township spike + fertile Tapi plain (`> 198/km²` everywhere) |
| **N.A.P.S** (Narora) | `440` | `0` (`EXCL`) | `0` (`EXCL`) | `895.45` -> **`1,071.12`** | `ctr = 3,876.3/km²` (`10 km min = 406.8/km²`) — also fails `seismic_zone 4 >= 4` |
| **TARAPUR** | `1,400` | `0` (`EXCL`) | `0` (`EXCL`) | `859.53` -> **`1,212.34`** | `ctr = 5,577.5/km²` (`10 km min = 504.7/km²`) — coastal Konkan/Boisar industrial corridor (`> 500/km²` everywhere) |
| **M.A.P.P.** | `440` | `0` (`EXCL`) | `0` (`EXCL`) | `908.74` -> **`1,266.95`** | `ctr = 3,848.7/km²` (`10 km min = 118.7/km²`) — Kalpakkam/Sadras coastal strip inside `10 km` |
| **KUNDANKULAM** (CEA) | `2,000` | `0` (`EXCL`) | `0` (`EXCL`) | `1743.14` -> **`null`** | Erroneous offshore Arabian Sea coords `(8.1691, 77.1327)` -> `0/49` valid pixels (`excluded` on offshore `null` guard; previously `56.44` before guarding `null`) |

   - **Why `10 km > 150/km²` Still Rejects All `8/8` Real Onshore Indian Plants**: Zooming from `50 km` to `10 km` fixes regional pollution on empty rural pockets (`#29 Telangana` `176.5 -> 136.9/km²`), **but fails on built nuclear plants for two proven physical reasons**: (1) WorldPop disaggregates population onto built-up industrial structures and plant townships sitting right inside the central `10 km` window (`2,298–6,609/km²` at every single reactor's exact coordinate), making `10 km` *denser* than `50 km`, and (2) rural coastal/riverine corridors across India average `200–1,200/km²`, fundamentally above a `150/km²` North American/Western siting cutoff. Real AERB regulations apply an uninhabited `1.6 km` Exclusion Zone + `5 km` Sterilized Zone + city distance thresholds rather than a `<= 150/km²` WorldPop `10 km` cap.
4. **Live === Batch Parity Confirmed (`3/3` Nuclear-Eligible Seeded Cells)**:
   - `#29 Telangana Plateau` (`16.85, 78.95`, `pop50=176.52`, `pop10=136.93`, `1,179.7 ms`): Live `78.06 / 62.50 / 20.70 / 89.89` === Seeded DB `78.06 / 62.50 / 20.70 / 89.89` (`GET /api/cells/locate` also returns `pop10=136.93`).
   - `#26 Vidarbha Plateau` (`20.40, 78.45`, `pop50=148.23`, `pop10=140.61`, `1,089.1 ms`): Live `77.09 / 56.11 / 50.62 / 92.00` === Seeded DB `77.09 / 56.11 / 50.62 / 92.00`.
   - `#32 Narmada-Chhindwara` (`22.45, 78.85`, `pop50=104.34`, `pop10=82.15`, `1,111.2 ms`): Live `75.79 / 54.59 / 53.32 / 89.83` === Seeded DB `75.79 / 54.59 / 53.32 / 89.83`.

### 24. Nuclear 10 km Rollback & Production Baseline Stabilization (Pre-UI Lock)
Concluded and formally documented the `10 km` Nuclear exclusion experiment as an **investigated-and-rejected refinement**, locking the backend and scoring engine for frontend/Stitch design:
1. **Rule Reverted, Context Retained ([nuclear.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/nuclear.js))**:
   - Reverted Nuclear's hard exclusion check back to `population_density > 150` (`50 km` mean), while keeping `population_density_local_10km` intact across `schema.sql` (`006` migration), [extract_population.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_population.py), [service/app.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/service/app.py), [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js), and [spatialUtils.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/utils/spatialUtils.js) as supplementary site context (`"10 km local vs 50 km regional"`).
2. **34-Cell Recompute & 9-Plant Calibration Confirmation**:
   - Recomputed all `34` seeded cells (`POST /api/score-all-cells` -> `{"cells_scored":34,"errors":[]}`), confirming Nuclear eligibility returns identically to **`2` cells**: **`#26 Vidarbha Plateau`** (`92.00`) and **`#32 Narmada-Chhindwara Basin`** (`89.83`), with **`#29 Telangana Plateau`** reverting cleanly to `EXCLUDED` (`population_density 176.52/km2 > 150/km2 limit`).
   - Re-ran the `9`-plant Nuclear calibration (`calibrate-historical-plants.js --types nuclear`, `0` errors, `median = 1,086.0 ms`), confirming exact return to **`1 / 9` (`11.1%`) passing (`KAIGA 880 MW = 80.42`**, mean all = **`8.94`**, mean eligible = **`80.42`**, combined `1,201`-plant dataset = **`1,170 / 1,201` [`97.4%`]** in [calibration_results_full.csv](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/calibration_results_full.csv)).
3. **Parity & Documentation Finalization**:
   - Confirmed live/batch `POST /api/score-point` parity after restart across **`#26 Vidarbha`** (`92.00`, `1,261.3 ms`), **`#32 Narmada-Chhindwara`** (`89.83`, `992.8 ms`), and **`#29 Telangana`** (`EXCL`, `1,012.8 ms`), with `pop50` and `pop10` both served live.
   - Documented in [SPEC.md](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/SPEC.md) & [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx) why `10 km` was rejected (post-construction plant/DAE colony WorldPop spikes `2,298–6,609/km²`) and stated plainly as a permanent modeling limitation that a flat density threshold simplifies real AERB discrete exclusion-zone radii (`1.6 km` / `5 km`).

## Completed
- **Part A (Grid Infrastructure HV Filtering)**: Added `voltage_kv` (`005` migration + [ingest_osm_grid.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/ingest_osm_grid.py) parsing `94.32%` of India OSM `power=line` ways), switched [extract_grid_infra.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/extract_grid_infra.py) & [geo_utils.py](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/data-pipeline-py/geo_utils.py) to `>= 132 kV` primary (`<= 25 km`) with `power=substation` fallback using `7×7` grid mean (`1.29–25.37 km`, differentiating `22/34` cells), and verified 100% live === batch parity.
- **Part B + Nuclear Scale Investigation Closed**: Populated `1,201` WRI Indian plants into `historical_plants`, calibrated the scoring engine (`1,170/1,201 = 97.4%` eligible; `851/851` solar mean `78.16`; `108/108` wind mean `60.85`; `210/233` hydro elig mean `62.21`), tested and rejected `10 km` Nuclear gating (`0/9` vs `1/9`), reverted [nuclear.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/scoring/nuclear.js) to `population_density > 150` while retaining `population_density_local_10km` (`006` migration) as supplementary context, and verified `2/34` seeded Nuclear eligibility (`#26` `92.00`, `#32` `89.83`) + live/batch parity across all metrics.
- **Backend/Scoring Stability Lock**: Scoring engine (`solar`, `wind`, `hydro`, `nuclear`), all `34` seeded grid cells, all `1,201` `historical_plants`, and live `/api/score-point` parity are verified consistent and stable as the foundation for Stitch UI/UX design.

### 25. Stitch UI/UX Redesign — Warm Earth-Tone Cartographic Theme (`HomePage`, `ExplorePage`, `AboutPage`)
Completed purely as a visual/UX upgrade layer with **zero changes** to backend routes, scoring behavior, or `frontend/src/api.js` (confirmed via `git status`):
1. **Stitch Project (`15148076109090933840`) — Code-to-Design & Screen Generation**:
   - Note: `@google/stitch` CLI was not installed on this machine, so the `StitchMCP` V2 workflow (`file_save` + `canvas_add` + `conversation_send_message` + `file_get`) was used directly.
   - Created `DESIGN.md` (`node_45585289842326502`) encoding the approved earth-tone cartographic palette (`#F5F0E6` sand background, `#FAF7F1` paper cards, `#EDE5D6` linen surfaces, `#DDD2BF` stone borders, `#1E1D19` charcoal ink, `#23211C` dark obsidian Explore chrome, consistent 4-color plant-type system: Solar `#C88719`, Wind `#557B59`, Hydro `#1D6B6E`, Nuclear `#B04E35`), typography (`Fraunces` optical serif headlines + `Manrope` body/UI + `JetBrains Mono` tabular data/coords).
   - Uploaded baseline HTML structure captures (`captures/home.html`, `captures/explore.html`, `captures/about.html`) and generated all three redesigned desktop screens via the Stitch design agent:
     - `screens/home/HomePage.html` (`node_5184312991818783612`)
     - `screens/explore/ExplorePage.html` (`node_2380628323193453133`)
     - `screens/about/AboutPage.html` (`node_3456330667493735010`)
   - Project URL: `https://stitch.google.com/projects/15148076109090933840`
2. **Design-to-Code Implementation (Zero New Dependencies)**:
   - Mapped Stitch Tailwind tokens cleanly into semantic CSS custom properties inside [App.css](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/App.css) + loaded `Fraunces`, `Manrope`, and `JetBrains Mono` in [index.html](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/index.html) (no Tailwind dependency added).
   - [Navbar.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/components/Navbar.jsx): Editorial paper header on `/` & `/about`, dark obsidian header on `/explore`, custom survey-reticle SVG brand mark.
   - [spatialUtils.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/utils/spatialUtils.js): Added `PLANT_THEME` (4-color palette tokens, siting summaries, and accurate `advantages` / `disadvantages` / `whyRealDataMatters` copy), `PLANT_ORDER`, and `aboutAnchor` (`#source-*`) on all 13 `PARAMETER_METADATA` entries while preserving existing `sourceUrl` fields untouched.
   - [HomePage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/HomePage.jsx): Topographic SVG hero, 5-metric calibration stat strip (`1,201`, `34`, `13`, `4`, `97.4%`), side-by-side Mode 1 / Mode 2 CTA cards with geospatial survey-reticle & 50 km grid icons, 4-color plant-type legend strip, "The Siting Challenge" + 3-step guide + 4 "Why PowerSite" strength cards, and dark obsidian data-sources trust strip footer.
   - [ExplorePage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/ExplorePage.jsx): Preserved **100%** of existing Leaflet map, `api.js` calls, `liveCacheRef`, Mode 1 Nominatim search/debounce/abort/confirmation/elapsed-timer/live-scoring flow, Mode 2 plant-type filter & `showExcluded` toggle, and unavailable-parameter handling. Restyled toolbar in dark obsidian, legend card in active plant-type accent color, earth-tone Leaflet marker palette (`#2F6F4E` / `#B7791F` / `#B85A34` / dashed `#8E867A`, Top 10 ring in active plant-type accent, subtle warm-atlas tile filter), floating warm paper side panel with score hero banner, clickable `/about#source-*` attribution links on every breakdown & parameter row, 2×2 4-color `All Plant Types` comparison grid, and **`About [Plant Type]`** contextual card (also updated live-loading text `"SRTM30m slope"` -> `"SRTM 90m slope"` to match the locked pipeline).
   - [AboutPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/AboutPage.jsx): Editorial header, 10 anchor-linked per-source detail cards (`#source-solar` through `#source-borders`) with smooth scroll + highlight pulse on hash navigation, compact additional-sources strip, 2×2 color-coded Scoring Methodology cards with proportional weight bars & exact `SPEC.md` hard exclusions, and warm ochre Current Limitations callout.
3. **Manual Accuracy Adjustments vs Stitch Drafts**:
   - Replaced Stitch's placeholder static SVG India map in `ExplorePage` with the real interactive React-Leaflet `<MapContainer>` and preserved all live data hooks.
   - Corrected generic exclusion/caveat copy guessed by Stitch in `AboutPage.html` (e.g., Solar `>15°` hard exclusion, Nuclear `Zone V` instead of `>= 4`, and the `10 km` Nuclear rejection explanation) so every displayed threshold and caveat matches `SPEC.md` and `backend/src/scoring/*` verbatim.
4. **Verification Results**:
   - `npm --prefix frontend run build`: **PASS** (`dist/` built cleanly in `334 ms`, `0` errors).
   - `git status`: Only `PROGRESS.md` and frontend presentation files (`index.html`, `App.css`, `Navbar.jsx`, `HomePage.jsx`, `ExplorePage.jsx`, `AboutPage.jsx`, `spatialUtils.js`) changed; **zero backend/API/scoring edits**.
   - Anchor parity check (`spatialUtils.js` `aboutAnchor` vs `AboutPage.jsx` `id`): **PASS (`10/10` exact match, `0` missing, `0` unused)**.
   - `npm --prefix backend run test:scoring`: **PASS (`136/136` results across `34` cells unchanged)**.
   - Live end-to-end API & dev-server probe (`localhost:5173`, `127.0.0.1:3001`, `127.0.0.1:8000`): **PASS** — Vite serves redesigned HTML with Google Fonts (`HTTP 200`), `GET /api/cells` (`34`), Mode 2 `scores-by-type` & `best-locations` (`Solar` #1 Thar `87.51`, `Wind` #1 Rayalaseema `71`, `Hydro` #1 Teesta `93.33`, `Nuclear` #1 Vidarbha `92`), `GET /api/cells/26/scores` + `locate` (`pop10=140.61`), Mode 1 `Nagpur` Nominatim search (`809.0 ms`) -> reverse (`1,170.9 ms`) -> live `POST /api/score-point` (`1,823.0 ms`, `solar 75.79`, `wind 54.4`, `hydro 50.8`, `nuclear EXCL`, `pop50=1472.62 / pop10=18148.15`, `0` unavailable).
   - **Browser Visual Check Note**: Automated Chrome DevTools check could not attach (`DevToolsActivePort` ENOENT on this machine — remote debugging disabled). Manual interactive visual spot-check in browser at `http://localhost:5173/` recommended (or enable `chrome://inspect/#remote-debugging`).

### 26. Real Plants Browser (`/plants`) & Full Site Report (`/explore/report`)
Built on top of the locked Stitch warm earth-tone design system (`Fraunces` + `Manrope` + `JetBrains Mono`, consistent 4-color plant-type palette) without changing any existing scoring or API behavior:
1. **New Backend Endpoints ([backend/src/routes/api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js))**:
   - `GET /api/historical-plants`: Supports `type` (`solar` / `wind` / `hydro` / `nuclear` or omit/`all`), `sort` (`capacity_mw` / `commissioning_year` / `name`, default `capacity_mw`), `order` (`asc` / `desc`, defaulting to `desc` for numeric and `asc` for `name`, `NULLS LAST` for `commissioning_year`), `limit` (default `50`, max `200`), and `offset` (default `0`). Returns `{ plants, total, counts_by_type, type, sort, order, limit, offset }` with `id`, `name`, `plant_type`, `capacity_mw`, `commissioning_year`, `lat`, `lon` and strict `400` validation.
   - `GET /api/historical-plants/nearby-or-similar`: Supports required `lat`, `lon`, `type` (`solar` / `wind` / `hydro` / `nuclear`) and optional `limit` (default `5`, max `25`). Computes exact WGS84 spheroidal geodesic distances in PostGIS via `ST_Distance(ST_SetSRID(ST_MakePoint(...), 4326)::geography, ...)` / `1000.0`, returning nearest real plants of that type sorted ascending by `distance_km`.
   - Restarted the local Express server on port `3001` cleanly so both new endpoints are live.
2. **Part A — Real Plants Browser Page (`/plants`)**:
   - Added [PlantsPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/PlantsPage.jsx), registered `/plants` in [App.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/App.jsx), and added `Plants` link in [Navbar.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/components/Navbar.jsx).
   - Features color-coded filter pills with live counts (`All 1,201`, `Solar 851`, `Wind 108`, `Hydro 233`, `Nuclear 9`), sort dropdown + asc/desc toggle + clickable table column headers, clean paginated table (no map, 50 rows/page, resets to page 1 on filter/sort change).
3. **Part B — Full Site Report (`/explore/report`) & Comparable Real Plants**:
   - Added [ReportPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/ReportPage.jsx) and registered `/explore/report` in [App.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/App.jsx); added `fetchHistoricalPlants()` & `fetchNearbyHistoricalPlants()` in [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/api.js).
   - Updated [ExplorePage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/ExplorePage.jsx) to add `"View Full Report →"` links on both the Mode 2 selected-plant panel and every ranked plant card in Mode 1 / comparison view, passing full state cleanly via React Router (`location.state` + query params so seeded-cell reports also reload gracefully via `cell_id`).
   - Displays site title/coordinates, prominent plant-type score banner (or exclusion reason), instant 4-color switcher to jump across Solar/Wind/Hydro/Nuclear reports for the same site, spacious Score Breakdown & all-13 Site Parameters cards with clickable `/about#source-*` links, 3-column expanded **Advantages / Disadvantages / Why Real Data Matters** section, and **Comparable Real Plants** calling `/api/historical-plants/nearby-or-similar` (explicitly framed as real Indian plants for regional context, not an exact match claim) plus link to `/plants`.
   - Styled seamlessly in [App.css](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/App.css) using the existing earth-tone tokens.
4. **End-to-End Verification Results**:
   - `node -c backend/src/routes/api.js`: **PASS**.
   - `npm --prefix frontend run build`: **PASS** (`dist/` built cleanly in `276 ms`, `0` errors).
   - `npm --prefix backend run test:scoring`: **PASS** (`136/136` unchanged across `34` cells).
   - `GET /api/historical-plants`: **PASS** — `1,201` total (`solar: 851`, `wind: 108`, `hydro: 233`, `nuclear: 9`), default `50` rows (`KUNDANKULAM 2000 MW` first), tail `offset=1200` (`1` row: `Sadeipali - REHPL Solar Power Plant 1 MW`), all type filters exact, `commissioning_year` desc/asc (`KISHENGANGA 2018` / `SIVASAMUNDRUM 1927`), `name` asc/desc (`Abhijeet` / `Zaheerabad 2`), and `400` validation guards passed.
   - `GET /api/historical-plants/nearby-or-similar`: **PASS** across Mode 2 seeded cells (`#7 Bhadla` Solar -> `Nokh 10.77 km`, `#27 Rayalaseema` Wind -> `Thimmapuram 28.62 km`, `#23 Teesta` Hydro -> `TEESTA-III 11.26 km`, `#26 Vidarbha` Nuclear -> `KAKRAPARA 539.02 km`) and Mode 1 live `Nagpur` (`search 230 ms` -> `reverse 929 ms` -> `score-point 1352 ms` [`solar=75.79, wind=54.4, hydro=50.8, nuclear=EXCL`] -> nearby Solar `Katol - Citra 53.11 km`), plus `400` validation guards.
   - Vite SPA routes (`/`, `/plants`, `/explore`, `/explore/report`, `/about`): all **HTTP 200**.

### 27. `/plants` Clustered Map View & "Analyze This Site" Mode 1 Handoff
Added a clustered Leaflet map view to `/plants` reusing PowerSite's Stitch earth-tone palette, `PLANT_THEME` colors, and Mode 1 confirmation/live-scoring flow without duplicating logic or breaking the existing paginated List view:
1. **Backend Endpoint Update ([backend/src/routes/api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/backend/src/routes/api.js))**:
   - Extended `GET /api/historical-plants` with optional `for_map=true` (also accepts `for_map=1`), returning all matching rows (`id`, `name`, `plant_type`, `capacity_mw`, `commissioning_year`, `lat`, `lon`) without pagination (max `1,201` total) plus `for_map: true` and `counts_by_type`.
   - Kept existing default-`50` paginated behavior (`limit` capped at `200`, `offset`, `sort`, `order`) completely unchanged for List view.
   - Restarted the Express backend process on port `3001` cleanly (`task-274`).
2. **New Dependency Added ([frontend/package.json](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/package.json))**:
   - Installed **`leaflet.markercluster` (`2.0.0`)** (ESM export `MarkerClusterGroup` + `dist/MarkerCluster.Default.css`) for smooth clustering of up to `1,201` real plant markers with zero React 19 / `react-leaflet` 5 peer-dependency conflicts.
3. **Frontend — `/plants` List/Map Toggle & Clustered Map ([PlantsPage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/PlantsPage.jsx), [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/api.js), [App.css](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/App.css))**:
   - Added `forMap` flag to `fetchHistoricalPlants()` in [api.js](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/api.js).
   - Added **List / Map** view toggle inside the toolbar (existing paginated table in List view unchanged; sort dropdown hides cleanly in Map view).
   - In Map view: full-width Leaflet map of India (`PlantClusterLayer` wrapping `new MarkerClusterGroup(...)` with `chunkedLoading`, `zoomToBoundsOnClick`, `spiderfyOnMaxZoom`, `showCoverageOnHover: false`), marker colors pulled directly from `PLANT_THEME` (Solar `#C88719`, Wind `#557B59`, Hydro `#1D6B6E`, Nuclear `#B04E35`), custom earth-tone cluster badges (active plant-type color when filtered, warm obsidian `#23211C` for All), bottom-left plant-type count legend, and dynamic type-pill filtering (closing side panel if active filter excludes the selected plant).
   - Clicking an individual marker highlights it and opens a floating warm paper side panel matching Explore's `.detail-panel` style: plant name, type chip with color dot, capacity (MW), commissioning year, exact 6-decimal coordinates, and **`Analyze This Site →`** button linking to `/explore?mode=location&lat=...&lon=...&label=...` (plus router `state.preselectLocation`).
4. **Frontend — Explore Mode 1 Reuse ([ExplorePage.jsx](file:///c:/Users/shiva/OneDrive/Desktop/tech/PowerSite/frontend/src/pages/ExplorePage.jsx))**:
   - Added a `useEffect` guarded by `prefillHandledKeyRef` that reads incoming `lat`/`lon`/`label` query params (or `location.state.preselectLocation`) in `mode=location` and calls the existing `beginPendingSelection(lat, lon, { initialName, fitMap: true })` directly — reusing Mode 1's exact ~50 km dashed box, reverse-geocode lookup, **Confirm & Analyze** gate, and live `POST /api/score-point` engine without duplicating code.
   - Explore Mode 1 search, Mode 2 filtering, and Full Site Report (`/explore/report`) remain unchanged.
5. **Verification Results & Honest Pending Live Test**:
   - `node -c backend/src/routes/api.js`: **PASS**.
   - `npm --prefix frontend run build`: **PASS** (`dist/` built cleanly in `522 ms`, `0` errors; minor Vite chunk-size warning at `544 kB`).
   - Validation `400` checks on live Express server (`:3001`): **PASS** (`bad type`, `bad sort`, `bad order`, `bad limit`, `bad offset`, `bad type w/ for_map=true`).
   - Vite SPA routes (`/`, `/plants`, `/explore`, `/explore/report`, `/about`): all **HTTP 200**.
   - Static wiring checks: confirmed `PLANT_THEME` reuse, `MarkerClusterGroup` integration, `analyze-this-site-btn` handoff, and `beginPendingSelection` reuse in `ExplorePage`.
   - **Pending live DB/scoring test (Docker Desktop stopped)**: Live queries for `GET /api/historical-plants?for_map=true` (`1,201` rows across All/Solar/Wind/Hydro/Nuclear) and end-to-end Mode 1 live scoring of 1 plant per type could not be executed in this turn because Docker Desktop is not running (`npipe:////./pipe/dockerDesktopLinuxEngine` missing, so `powersite-postgis` `:5432` and `powersite-scoring-service` `:8000` are offline). Once Docker Desktop is started and `docker compose up -d` is run, those 4-type live checks can be executed immediately.

## In Progress
- `/plants` clustered map view and "Analyze This Site" Mode 1 handoff are built and validated statically; awaiting Docker Desktop startup to run live DB `for_map=true` and 4-type Mode 1 live-scoring tests (and interactive browser spot-check).

## Known Issues / Weak Points
- **Documented & Closed Modeling Limitations** *(explicitly accepted for v1 rather than left open)*:
  - **Nuclear Flat Density Cutoff (`50 km > 150/km²`)**: Simplifies Indian AERB siting rules (which use `1.6 km` / `5 km` exclusion radii rather than a uniform regional density cap), excluding `6/8` coastal/riverine Indian stations (`187–909/km²`) while passing `KAIGA` (`80.42`) and rejecting Zone IV `N.A.P.S`; `population_density_local_10km` (`2,298–6,609/km²` at active complexes) is stored solely for context.
  - **Hydro River Completeness & Coastal Classification**: `rivers-of-india` omits un-relationed hill rivers (`Kundah`, `Ranganadi`, `Kolab`, `Kopili`, `Umiam`, `Doyang`), and `water_type` picks coastline over inland rivers when `coast_km < fresh_km` (`Kuttiadi`, `Kodayar`), accounting for all `23/23` Hydro exclusions; flat-slope canal/reservoir dams (`slope < 2°`) lose `35` slope points without discharge (`m³/s`) data.
  - **Wind Spatial Resolution & Quota**: NASA POWER `50 km` / `50 m` winds underestimate mountain-pass wind farms (Idukki/Theni/Palakkad Gap `3.89 m/s` -> `0/50` pts) and hit an IP `429` rolling limit under rapid bursts (`722+` queries).
  - **Substation Voltage Unfiltered**: OSM `power=substation` fallback features are un-tagged for kV (`#9 Spiti` `25.37 km`, `#34 Andaman` `16.80 km`).

## Next Steps
- **Interactive Browser Spot-Check**: Open `http://localhost:5173/`, test clicking through Mode 1 Nagpur search + confirm + live score, Mode 2 Solar/Wind/Hydro/Nuclear filtering, and `/about#source-*` anchor jumps visually.
- **Deferred Future Data Upgrades**: Replace `ecthiender/rivers-of-india` with HydroRIVERS + OSM `waterway=river` ways, replace NASA POWER with local Global Wind Atlas `100 m` rasters, render `50 km` cell polygons on `/explore`, and add Mode 1 polygon selection.