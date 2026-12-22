# PowerSite

**Data-driven power plant siting advisor for the Indian subcontinent.**

PowerSite evaluates any `~50 km × 50 km` region across India for utility-scale **Solar**, **Wind**, **Hydro**, and **Nuclear** power plant suitability on a transparent `0–100` scale with hard safety exclusions. It combines a **React + Leaflet** cartographic UI, a **Node.js / Express** scoring & API server, **PostgreSQL + PostGIS** spatial indexing, and a **Dockerized Python FastAPI GIS microservice** backed by **13 real satellite and government datasets**—blindly calibrated against **1,201 operational Indian power plants** (`WRI Global Power Plant Database`).

---

## Highlights

- **Dual Exploration Modes (`/explore`)**
  - **Mode 1 — By Location:** Search any Indian city/district (via a rate-limited OpenStreetMap Nominatim backend relay) or click anywhere on the map → preview the exact dashed `~50 km × 50 km` box → explicit **Confirm & Analyze** gate → live scoring across all 13 parameters in **`0.63–1.8 s`**.
  - **Mode 2 — By Plant Type:** Filter and rank `34` representative reference `50 km` grid cells across India with Top 10 highlights, excluded hazard markers, full parameter breakdowns, and clickable source attribution links (`/about#source-*`).
- **Full Site Report (`/explore/report`)**: Spacious technology-specific report with complete breakdown, instant 4-color switcher across Solar/Wind/Hydro/Nuclear for the same site, expanded *Advantages / Disadvantages / Why Real Data Matters* guidance, and **Comparable Real Plants** ranked by WGS84 geodesic distance (`ST_Distance`).
- **Real Indian Plants Browser (`/plants`)**: Filterable, sortable, paginated directory **and** clustered Leaflet map (`leaflet.markercluster`) of all **1,201** WRI Indian power plants—click any marker to send its exact coordinates straight into Mode 1's live scoring engine (**Analyze This Site**).
- **Exact Batch === Live Parity**: Both offline ingestion scripts and the always-on FastAPI microservice execute the exact same shared Python extractors over identical local rasters and PostGIS tables, feeding identical pure JavaScript scoring functions.
- **Full Provenance & Limitations (`/about`)**: Every score-breakdown row links directly to its anchor-linked dataset card (`#source-solar` through `#source-borders`), methodology weight bars, and documented modeling caveats.

---

## Architecture

```mermaid
flowchart LR
  UI["React 19 + Vite + Leaflet<br/>(:5173)"] -->|REST / JSON| API["Node.js + Express API<br/>(:3001)"]
  API --> Scoring["Pure Scoring Engine<br/>(solar, wind, hydro, nuclear)"]
  API --> Nom["Nominatim Relay<br/>(User-Agent + >=1.1s queue)"]
  API --> DB[("PostgreSQL 16 + PostGIS 3.4<br/>(:5432, SRID 4326)")]
  API -->|POST /score-point| PY["Python FastAPI GIS Service<br/>(:8000, Docker)"]
  PY --> DB
  PY --> Rasters["Local Rasters & Vectors<br/>SRTM 90m · WorldCover 40m · WorldPop 1km<br/>Natural Earth · OSM Rivers · GeoNames · BIS"]
  PY --> Ext["Live Point APIs<br/>Global Solar Atlas · NASA POWER"]
```

### Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8, React Router 7, Leaflet 1.9, `react-leaflet` 5, `leaflet.markercluster` 2.0, custom CSS design tokens (`Fraunces`, `Manrope`, `JetBrains Mono`) |
| **Backend API** | Node.js, Express 5, `pg`, `dotenv`, `cors` |
| **Spatial Database** | PostgreSQL 16 + PostGIS 3.4 (`SRID 4326`, GiST & composite indexes, SQL migrations `001`–`006`) |
| **Python GIS Microservice** | Docker (`osgeo/gdal`), FastAPI, Uvicorn, `rasterio`, `geopandas`, `shapely`, `pyproj`, `osmium` |

---

## Real Data Sources (13 Parameters, Zero Placeholders)

| Parameter(s) | Dataset / Source | Method |
|---|---|---|
| `solar_irradiance` | Global Solar Atlas LTA JSON API | Centroid annual `GHI / 365` (`kWh/m²/day`) |
| `wind_speed` | NASA POWER climatology (`WS50M`) | Centroid `50 m` hub-height annual avg (`m/s`) |
| `elevation`, `slope` | Local CGIAR-CSI SRTM v4.1 (`90 m` India GeoTIFF, `804.8 MB`) | 6-decimal canonical centroid + `±1 km` cardinal max gradient |
| `water_distance_km`, `water_type` | Natural Earth 1:10m coastlines/lakes + `533` perennial OSM India river relations | `7×7` (`49`-pt) WGS84 geodesic minimum |
| `population_density`, `population_density_local_10km` | WorldPop 2020 India `1 km` UN-adjusted | `7×7` mean (`50 km` active gate + `10 km` display context) |
| `major_city_distance_km` | GeoNames `cities15000.zip` (`102` Indian `pop >= 500k` cities) | WGS84 geodesic distance from centroid |
| `seismic_zone` | BIS IS 1893:2016 shapefile (`data.gov.in` / BharAtlas) | Centroid point-in-polygon (`Zones II–V`) |
| `land_cover_type` | Local ESA WorldCover 2021 v200 (`40 m` merged mosaic, `563.8 MB`) | `7×7` modal class (`94.1%` match vs raw `10 m`) |
| `grid_infra_distance_km` | Geofabrik `india-latest.osm.pbf` → PostGIS `grid_infrastructure` (`63,250` rows) | `7×7` mean distance to `>= 132 kV` lines (`<= 25 km`), else substations |
| `border_distance_km` | Natural Earth 1:10m international boundary segments (`27` lines) | WGS84 geodesic distance from centroid |

> Additional datasets: **WRI Global Power Plant Database** (`1,201` Indian plants for blind calibration & `/plants`), **OpenStreetMap Nominatim** (Mode 1 geocoding relay), and **OpenStreetMap** map tiles.

---

## Calibration Proof (`1,201` Real Indian Plants)

All `1,201` Solar, Wind, Hydro, and Nuclear plants in India (`83,537.8 MW`) from the WRI Global Power Plant Database were evaluated blindly through `POST /api/score-point`:

| Plant Type | Plants (`n`) | Capacity (`MW`) | Eligible (Non-Excluded) | Mean (Eligible) | Median (Eligible) | Range |
|---|---:|---:|---:|---:|---:|---|
| **Solar** | `851` | `25,549.1` | **`851 / 851` (`100.0%`)** | **`78.16`** | `78.47` | `49.58–88.63` |
| **Wind** | `108` | `3,647.2` | **`108 / 108` (`100.0%`)** | **`60.85`** | `62.63` | `36.78–72.40` |
| **Hydro** | `233` | `45,561.5` | **`210 / 233` (`90.1%`)** | **`62.21`** | `58.52` | `21.14–94.99` |
| **Nuclear** | `9` | `8,780.0` | **`1 / 9` (`11.1%`)** (`KAIGA`, `80.42`) | `80.42` | `80.42` | `80.42` |
| **Combined** | **`1,201`** | **`83,537.8`** | **`1,170 / 1,201` (`97.4%`)** | **`73.70`** | — | `21.14–94.99` |

Full calibration output is saved in [`data-pipeline-py/calibration_results_full.csv`](data-pipeline-py/calibration_results_full.csv).

---

## Key Engineering Highlights & Documented Limitations

- **~10× live latency speedup:** Replacing live OSM Overpass timeouts (`7–8 s`) and remote `/vsicurl/` ESA WorldCover COG reads (`5–13.6 s`) with pre-ingested PostGIS power features (`63,250` rows, `94.32%` parsed `voltage_kv`) and local merged GeoTIFFs cut `POST /api/score-point` from `7.3–13.8 s` (with missing grid scores) down to **`0.63–1.8 s`** with `13/13` parameters populated.
- **Investigated & rejected `10 km` Nuclear gate:** A tighter `~10 km` WorldPop exclusion gate was tested and reverted after post-construction plant/DAE township disaggregation spikes (`2,298–6,609/km²`) dropped real Nuclear calibration from `1/9` to `0/9`. The production gate remains `50 km` `population_density > 150/km²` (explicitly documented as a v1 simplification of AERB's discrete `1.6 km` / `5 km` exclusion radii), with `10 km` density retained strictly as UI inspection context.
- **Known v1 caveats:** `rivers-of-india` omits minor un-relationed hill rivers (`23/23` Hydro exclusions trace to missing relations or coastal priority), NASA POWER `50 km / 50 m` wind smooths narrow mountain passes, fallback `power=substation` features lack uniform kV tagging, and Mode 2 ranks `34` representative reference cells (full-India tiling is a future upgrade).

---

## Local Setup

### Prerequisites
- **Docker Desktop** (for `db` PostGIS + `scoring-service` FastAPI microservice)
- **Node.js** `18+` (for Express backend & Vite frontend)
- **npm**

### 1. Clone the Repository

```bash
git clone https://github.com/Shivansh12-hub/Power_site.git
cd Power_site
```

### 2. Configure Backend Environment

```bash
cp backend/.env.example backend/.env
```

Default values in `backend/.env.example`:

```env
PORT=3001
FRONTEND_ORIGIN=http://localhost:5173
PGHOST=localhost
PGPORT=5432
PGDATABASE=powersite
PGUSER=powersite
PGPASSWORD=powersite_dev
PYTHON_SERVICE_URL=http://127.0.0.1:8000
```

> Note: Keep `127.0.0.1:8000` (IPv4 loopback) on Windows to avoid `localhost` IPv6 resolution hangs between Node.js and Docker.

### 3. Start PostgreSQL/PostGIS & Python GIS Microservice

Make sure Docker Desktop is running, then:

```bash
docker compose up -d
```

This starts:
- `powersite-postgis` on `localhost:5432`
- `powersite-scoring-service` on `http://127.0.0.1:8000` (health check: `GET /health`)

### 4. Install Dependencies, Run Migrations & Seed

```bash
npm --prefix backend install
npm --prefix frontend install

npm --prefix backend run db:migrate
npm --prefix backend run db:seed
```

### 5. (Optional) Ingest Full Local Geospatial Datasets

> **Large downloads (~3.5 GB+ total):** Local rasters and OSM PBF files under `data-pipeline-py/data/` are gitignored and **not** included in the repository. On a fresh machine, run the pipeline scripts inside the `pipeline-py` Docker profile to populate `grid_infrastructure`, `historical_plants`, and real `cell_parameters` / local GeoTIFFs:

```bash
docker compose --profile pipeline run --rm pipeline-py python3 download_osm_pbf.py
docker compose --profile pipeline run --rm pipeline-py python3 ingest_osm_grid.py
docker compose --profile pipeline run --rm pipeline-py python3 build_local_srtm.py
docker compose --profile pipeline run --rm pipeline-py python3 build_local_worldcover.py
docker compose --profile pipeline run --rm pipeline-py python3 ingest_historical_plants.py
# Then run the individual extract_*.py scripts to refresh cell_parameters
```

See [`SPEC.md`](SPEC.md) and [`PROGRESS.md`](PROGRESS.md) for dataset URLs and exact extraction steps.

### 6. Start Backend & Frontend

In separate terminals:

```bash
# Terminal 1 — Express backend (:3001)
npm --prefix backend start

# Terminal 2 — Vite frontend (:5173)
npm --prefix frontend run dev
```

Open **http://localhost:5173**.

### 7. Verify Everything Works

```bash
# Scoring sanity check across all 34 seeded cells (136 results)
npm --prefix backend run test:scoring

# Frontend production build check
npm --prefix frontend run build

# Health probes
curl http://localhost:3001/test-db-connection
curl http://127.0.0.1:8000/health
```

---

## API Overview

| Method & Endpoint | Purpose |
|---|---|
| `GET /test-db-connection` | Confirms PostgreSQL + PostGIS connectivity |
| `GET /api/cells` | Returns all `grid_cells` with derived centroid lat/lon |
| `GET /api/cells/scores-by-type?plant_type=solar` | Returns all cells scored/excluded for one plant type |
| `GET /api/cells/:id/scores` | Full 4-plant scores & JSONB breakdowns for one cell |
| `GET /api/cells/locate?lat=...&lon=...` | PostGIS `ST_Contains` lookup returning containing cell & parameters |
| `GET /api/best-locations?plant_type=solar&limit=10` | Top N non-excluded reference cells |
| `POST /api/score-all-cells` | Recomputes and upserts `plant_scores` for all seeded cells |
| `POST /api/score-point` | Live single-point scoring via Python `scoring-service` (`{ lat, lon }`) |
| `GET /api/geocode/search?q=Nagpur&limit=5` | Rate-limited OpenStreetMap Nominatim forward search relay |
| `GET /api/geocode/reverse?lat=...&lon=...` | Rate-limited OpenStreetMap Nominatim reverse-geocode relay |
| `GET /api/historical-plants` | Filterable, sortable, paginated list of `1,201` real plants (`for_map=true` returns all matching rows for map clustering) |
| `GET /api/historical-plants/nearby-or-similar` | Nearest real plants of a given `type` by PostGIS WGS84 geodesic distance |

Full request/response contracts are documented in [`SPEC.md`](SPEC.md).

---

## Project Structure

```text
PowerSite/
├── backend/
│   ├── db/                 # schema.sql, migrations (001–006), migrate.js, seed.js
│   └── src/
│       ├── index.js        # Express entrypoint & CORS config
│       ├── routes/api.js   # All /api/* endpoints + Nominatim relay
│       └── scoring/        # Pure functions: solar.js, wind.js, hydro.js, nuclear.js, helpers.js
├── frontend/
│   └── src/
│       ├── components/     # Navbar.jsx
│       ├── pages/          # HomePage, ExplorePage, ReportPage, PlantsPage, AboutPage
│       ├── utils/          # spatialUtils.js (50 km bounds, PLANT_THEME, source anchors)
│       ├── api.js          # API client & Nominatim pacing queue
│       └── App.css         # Warm earth-tone design tokens & responsive layout
├── data-pipeline/          # Node.js ingestion & calibration scripts
├── data-pipeline-py/       # Dockerized GDAL/rasterio/geopandas ETL + FastAPI service/app.py
├── docker-compose.yml      # PostGIS db, pipeline-py profile, scoring-service
├── SPEC.md                 # Schema, formulas, data caveats & API contracts
└── PROGRESS.md             # Chronological engineering log & verification history
```

---

## Documentation

- [`SPEC.md`](SPEC.md) — Database schema, scoring formulas, missing-parameter policy, data caveats, and API contracts
- [`PROGRESS.md`](PROGRESS.md) — Full engineering log, calibration tables, before/after benchmarks, and design decisions
