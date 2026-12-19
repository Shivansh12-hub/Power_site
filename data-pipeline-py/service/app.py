from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from extract_borders import compute_border_for_point, load_india_borders
from extract_city_distance import compute_city_distance_for_point, load_indian_major_cities
from extract_elevation import (
    DEFAULT_SRTM_PATH,
    ensure_local_srtm,
    extract_elevation_and_slope_for_point,
)
from extract_grid_infra import extract_grid_infra_for_cell
from extract_land_cover import DEFAULT_WORLDCOVER_PATH, ensure_local_worldcover, extract_land_cover_for_cell
from extract_population import (
    compute_local_population_density_for_point,
    compute_population_for_cell,
    ensure_worldpop_raster,
)
from extract_seismic_zone import (
    compute_seismic_zone_for_point,
    ensure_seismic_shapefile,
    load_seismic_zones,
)
from extract_solar_wind import fetch_gsa_ghi_daily
from extract_water import compute_water_for_cell, load_water_layers
from geo_utils import DEFAULT_GRID_N, build_50km_cell_bounds, build_cell_sample_points
from live_apis import fetch_nasa_power_point

DATA_DIR = Path("/app/data")


class ScorePointRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)


@asynccontextmanager
async def lifespan(app: FastAPI):
    t0 = time.perf_counter()
    vectors_dir = DATA_DIR / "vectors"

    water_layers = load_water_layers(vectors_dir)
    india_borders = load_india_borders(vectors_dir)
    cities = load_indian_major_cities(DATA_DIR / "geonames" / "cities15000.zip")
    seismic_zones = load_seismic_zones(
        ensure_seismic_shapefile(DATA_DIR / "seismic" / "Seismic_Zones.shp.zip")
    )
    worldpop_path = ensure_worldpop_raster(DATA_DIR / "worldpop" / "ind_pd_2020_1km_UNadj.tif")
    worldcover_path = ensure_local_worldcover(DEFAULT_WORLDCOVER_PATH)
    srtm_path = ensure_local_srtm(DEFAULT_SRTM_PATH)

    app.state.layers = {
        "ne_coast": water_layers["ne_coast"],
        "freshwater_gdf": water_layers["freshwater_gdf"],
        "india_borders": india_borders,
        "cities": cities,
        "seismic_zones": seismic_zones,
        "worldpop_path": worldpop_path,
        "worldcover_path": worldcover_path,
        "srtm_path": srtm_path,
    }
    app.state.startup_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    yield


app = FastAPI(
    title="PowerSite Live Parameter Service",
    version="1.0.0",
    lifespan=lifespan,
)


def _timed(fn, *args, **kwargs):
    t0 = time.perf_counter()
    try:
        value = fn(*args, **kwargs)
        return True, value, None, round((time.perf_counter() - t0) * 1000.0, 1)
    except Exception as exc:
        return False, None, str(exc), round((time.perf_counter() - t0) * 1000.0, 1)


@app.get("/health")
def health():
    layers = getattr(app.state, "layers", None)
    if not layers:
        raise HTTPException(status_code=503, detail="Preloaded layers not initialized")
    return {
        "status": "ok",
        "startup_ms": getattr(app.state, "startup_ms", None),
        "preloaded_layers": {
            "coastlines": len(layers["ne_coast"]),
            "freshwater_features": len(layers["freshwater_gdf"]),
            "border_segments": len(layers["india_borders"]),
            "major_cities": len(layers["cities"]),
            "seismic_polygons": len(layers["seismic_zones"]),
            "worldpop_raster": layers["worldpop_path"].name,
            "worldcover_raster": layers["worldcover_path"].name,
            "srtm_raster": layers["srtm_path"].name,
        },
    }


@app.post("/score-point")
def score_point(req: ScorePointRequest):
    layers = getattr(app.state, "layers", None)
    if not layers:
        raise HTTPException(status_code=503, detail="Service initializing")

    t_start = time.perf_counter()
    lat = round(float(req.lat), 6)
    lon = round(float(req.lon), 6)

    cell = build_50km_cell_bounds(lat, lon)
    sample_pts = build_cell_sample_points(cell, DEFAULT_GRID_N)

    # Execute independent live API calls and geospatial lookups concurrently
    with ThreadPoolExecutor(max_workers=11) as pool:
        fut_solar = pool.submit(_timed, fetch_gsa_ghi_daily, lat, lon)
        fut_nasa = pool.submit(_timed, fetch_nasa_power_point, lat, lon)
        fut_terrain = pool.submit(
            _timed, extract_elevation_and_slope_for_point, lat, lon, layers["srtm_path"]
        )
        fut_lc = pool.submit(
            _timed,
            extract_land_cover_for_cell,
            cell,
            sample_pts,
            DEFAULT_GRID_N,
            layers["worldcover_path"],
        )
        fut_grid = pool.submit(
            _timed,
            extract_grid_infra_for_cell,
            cell,
            sample_pts,
            None,
            DEFAULT_GRID_N,
        )
        fut_water = pool.submit(
            _timed,
            compute_water_for_cell,
            cell,
            sample_pts,
            layers["ne_coast"],
            layers["freshwater_gdf"],
        )
        fut_pop = pool.submit(
            _timed, compute_population_for_cell, sample_pts, layers["worldpop_path"]
        )
        fut_pop_local = pool.submit(
            _timed,
            compute_local_population_density_for_point,
            lat,
            lon,
            layers["worldpop_path"],
        )
        fut_city = pool.submit(
            _timed, compute_city_distance_for_point, lon, lat, layers["cities"]
        )
        fut_seismic = pool.submit(
            _timed, compute_seismic_zone_for_point, lon, lat, layers["seismic_zones"]
        )
        fut_border = pool.submit(
            _timed, compute_border_for_point, lon, lat, layers["india_borders"]
        )

        ok_solar, gsa_val, err_solar, ms_solar = fut_solar.result()
        ok_nasa, nasa_res, err_nasa, ms_nasa = fut_nasa.result()
        ok_terrain, terrain_res, err_terrain, ms_terrain = fut_terrain.result()
        ok_lc, lc_res, err_lc, ms_lc = fut_lc.result()
        ok_grid, grid_res, err_grid, ms_grid = fut_grid.result()
        ok_water, water_res, err_water, ms_water = fut_water.result()
        ok_pop, pop_res, err_pop, ms_pop = fut_pop.result()
        ok_pop_local, pop_local_res, err_pop_local, ms_pop_local = fut_pop_local.result()
        ok_city, city_res, err_city, ms_city = fut_city.result()
        ok_seis, seis_res, err_seis, ms_seis = fut_seismic.result()
        ok_border, border_res, err_border, ms_border = fut_border.result()

    errors = {}
    diagnostics = {}

    # 1. Solar irradiance (Global Solar Atlas primary, NASA POWER fallback)
    if ok_solar and gsa_val is not None:
        solar_val = gsa_val
        solar_prov = "live_api"
    elif ok_nasa and nasa_res and nasa_res.get("solar_irradiance_nasa") is not None:
        solar_val = nasa_res["solar_irradiance_nasa"]
        solar_prov = "live_api_fallback"
        if err_solar:
            errors["solar_irradiance_primary"] = err_solar
    else:
        solar_val = None
        solar_prov = "unavailable"
        errors["solar_irradiance"] = err_solar or "GSA and NASA irradiance unavailable"

    # 2. Wind speed (NASA POWER WS50M)
    if ok_nasa and nasa_res:
        wind_val = nasa_res["wind_speed"]
        wind_prov = "live_api"
    else:
        wind_val = None
        wind_prov = "unavailable"
        errors["wind_speed"] = err_nasa

    # 3 & 4. Elevation and Slope (local India SRTM 90m raster)
    if ok_terrain and terrain_res:
        elev_val = terrain_res["elevation"]
        slope_val = terrain_res["slope"]
        elev_prov = "live_computed"
        slope_prov = "live_computed"
        diagnostics["terrain_valid_neighbors"] = terrain_res["valid_neighbors"]
    else:
        elev_val = None
        slope_val = None
        elev_prov = "unavailable"
        slope_prov = "unavailable"
        errors["elevation_slope"] = err_terrain

    # 5 & 6. Water distance & type (7x7 grid min vs Natural Earth + OSM India rivers)
    if ok_water and water_res:
        water_dist_val = water_res["water_distance_km"]
        water_type_val = water_res["water_type"]
        water_dist_prov = "live_computed"
        water_type_prov = "live_computed"
        diagnostics["water"] = {
            "coast_km": water_res["coast_km"],
            "fresh_km": water_res["fresh_km"],
            "nearest_fresh_name": water_res["fresh_name"],
        }
    else:
        water_dist_val = None
        water_type_val = None
        water_dist_prov = "unavailable"
        water_type_prov = "unavailable"
        errors["water"] = err_water

    # 7. Population density (WorldPop 2020 1km 7x7 mean over 50km box & 10km local box)
    if ok_pop and pop_res is not None:
        pop_val = pop_res["population_density"]
        pop_prov = "live_computed"
        diagnostics["population"] = pop_res
    else:
        pop_val = None
        pop_prov = "unavailable"
        errors["population_density"] = err_pop or "All 49 WorldPop samples returned nodata"

    if ok_pop_local and pop_local_res is not None:
        pop_local_val = pop_local_res["population_density"]
        pop_local_prov = "live_computed"
        diagnostics["population_local_10km"] = pop_local_res
    else:
        pop_local_val = None
        pop_local_prov = "unavailable"
        errors["population_density_local_10km"] = (
            err_pop_local or "All 49 local 10km WorldPop samples returned nodata"
        )

    # 8. Major city distance (GeoNames 500k+ cities)
    if ok_city and city_res:
        city_val = city_res["major_city_distance_km"]
        city_prov = "live_computed"
        diagnostics["nearest_city"] = city_res
    else:
        city_val = None
        city_prov = "unavailable"
        errors["major_city_distance_km"] = err_city

    # 9. Seismic zone (BIS IS 1893:2016 polygons)
    if ok_seis and seis_res:
        seis_val = seis_res["seismic_zone"]
        seis_prov = "live_computed"
        diagnostics["seismic"] = seis_res
    else:
        seis_val = None
        seis_prov = "unavailable"
        errors["seismic_zone"] = err_seis

    # 10. Land cover (ESA WorldCover 2021 COGs 7x7 mode)
    if ok_lc and lc_res:
        lc_val = lc_res["land_cover_type"]
        lc_prov = "live_computed"
        diagnostics["land_cover"] = {
            "esa_code": lc_res["esa_code"],
            "mode_count": lc_res["mode_count"],
            "effective_samples": lc_res["effective_samples"],
            "note": lc_res["note"],
        }
    else:
        lc_val = None
        lc_prov = "unavailable"
        errors["land_cover_type"] = err_lc

    # 11. Grid infrastructure distance (local PostGIS grid_infrastructure GiST query)
    if ok_grid and grid_res and grid_res.get("dist_km") is not None:
        grid_val = grid_res["dist_km"]
        grid_prov = "live_computed"
        diagnostics["grid_infra"] = {
            "feature_kind": grid_res["feature_kind"],
            "selection_mode": grid_res.get("selection_mode"),
            "nearest_voltage_kv": grid_res.get("nearest_voltage_kv"),
            "min_dist_km": grid_res.get("min_dist_km"),
            "osm_id": grid_res["osm_id"],
            "line_count": grid_res["line_count"],
            "substation_count": grid_res["substation_count"],
            "search_radius_deg": grid_res["search_radius_deg"],
        }
    else:
        grid_val = None
        grid_prov = "unavailable"
        errors["grid_infra_distance_km"] = (
            (grid_res or {}).get("status") if ok_grid else err_grid
        )

    # 12. International border distance (Natural Earth 1:10m segments)
    if ok_border and border_res:
        border_val = border_res["border_distance_km"]
        border_prov = "live_computed"
        diagnostics["border"] = border_res["nearest_border"]
    else:
        border_val = None
        border_prov = "unavailable"
        errors["border_distance_km"] = err_border

    total_ms = round((time.perf_counter() - t_start) * 1000.0, 1)

    parameters = {
        "solar_irradiance": solar_val,
        "wind_speed": wind_val,
        "elevation": elev_val,
        "slope": slope_val,
        "water_distance_km": water_dist_val,
        "water_type": water_type_val,
        "population_density": pop_val,
        "population_density_local_10km": pop_local_val,
        "major_city_distance_km": city_val,
        "seismic_zone": seis_val,
        "land_cover_type": lc_val,
        "grid_infra_distance_km": grid_val,
        "border_distance_km": border_val,
    }

    provenance = {
        "solar_irradiance": solar_prov,
        "wind_speed": wind_prov,
        "elevation": elev_prov,
        "slope": slope_prov,
        "water_distance_km": water_dist_prov,
        "water_type": water_type_prov,
        "population_density": pop_prov,
        "population_density_local_10km": pop_local_prov,
        "major_city_distance_km": city_prov,
        "seismic_zone": seis_prov,
        "land_cover_type": lc_prov,
        "grid_infra_distance_km": grid_prov,
        "border_distance_km": border_prov,
    }

    return {
        "lat": lat,
        "lon": lon,
        "cell_bounds": {
            "minx": cell["minx"],
            "miny": cell["miny"],
            "maxx": cell["maxx"],
            "maxy": cell["maxy"],
        },
        "parameters": parameters,
        "provenance": provenance,
        "metadata": {
            "grid_sampling": f"{DEFAULT_GRID_N}x{DEFAULT_GRID_N} ({DEFAULT_GRID_N * DEFAULT_GRID_N} pts)",
            "total_ms": total_ms,
            "step_ms": {
                "solar_irradiance": ms_solar,
                "nasa_power_wind": ms_nasa,
                "elevation_slope": ms_terrain,
                "land_cover_type": ms_lc,
                "grid_infra_distance_km": ms_grid,
                "water": ms_water,
                "population_density": ms_pop,
                "population_density_local_10km": ms_pop_local,
                "major_city_distance_km": ms_city,
                "seismic_zone": ms_seis,
                "border_distance_km": ms_border,
            },
            "errors": errors,
            "diagnostics": diagnostics,
        },
    }
