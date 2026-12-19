import json
import math
import urllib.request
from pathlib import Path

import numpy as np
import rasterio

from db import fetch_grid_cells, get_connection
from geo_utils import DEFAULT_GRID_N, build_10km_cell_bounds, build_cell_sample_points

WORLDPOP_URL = (
    "https://data.worldpop.org/GIS/Population_Density/"
    "Global_2000_2020_1km_UNadj/2020/IND/ind_pd_2020_1km_UNadj.tif"
)
GRID_N = DEFAULT_GRID_N  # 7x7 = 49 evenly-spaced sample points across each box
LOCAL_POP_BOX_KM = 10.0  # ~10km x 10km centered zone for Nuclear siting density check


def ensure_worldpop_raster(raster_path: Path) -> Path:
    """Ensure the WorldPop India 2020 1km UN-adjusted GeoTIFF exists locally."""
    if raster_path.exists() and raster_path.stat().st_size > 10_000_000:
        return raster_path

    raster_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading WorldPop 2020 India raster from {WORLDPOP_URL}...")
    req = urllib.request.Request(
        WORLDPOP_URL, headers={"User-Agent": "PowerSite-DataPipeline/1.0"}
    )
    with urllib.request.urlopen(req, timeout=300) as resp:
        raster_path.write_bytes(resp.read())
    return raster_path


def is_valid_pixel(val: float, nodata) -> bool:
    if val is None or not math.isfinite(val):
        return False
    if nodata is not None and math.isclose(val, float(nodata), rel_tol=1e-6, abs_tol=1e-6):
        return False
    if val < 0:
        return False
    return True


def summarize_population_samples(raw_slice: list[float], nodata) -> dict | None:
    """Compute mean/median/min/max population density across valid non-nodata samples."""
    valid_vals = [v for v in raw_slice if is_valid_pixel(v, nodata)]
    nodata_count = len(raw_slice) - len(valid_vals)
    if not valid_vals:
        return None

    arr = np.array(valid_vals, dtype=float)
    return {
        "population_density": round(float(arr.mean()), 2),
        "worldpop_median_per_km2": round(float(np.median(arr)), 2),
        "worldpop_min_per_km2": round(float(arr.min()), 2),
        "worldpop_max_per_km2": round(float(arr.max()), 2),
        "valid_samples": len(valid_vals),
        "nodata_samples": nodata_count,
    }


def sample_population_points(sample_pts: list, raster_path: Path, src=None) -> dict | None:
    """Sample WorldPop GeoTIFF across sample_pts (reusing src if provided) and summarize stats."""
    if src is not None:
        raw_slice = [float(v[0]) for v in src.sample(sample_pts)]
        nodata = src.nodata
    else:
        with rasterio.open(raster_path) as opened:
            raw_slice = [float(v[0]) for v in opened.sample(sample_pts)]
            nodata = opened.nodata
    return summarize_population_samples(raw_slice, nodata)


def compute_population_for_cell(sample_pts: list, raster_path: Path, src=None) -> dict | None:
    """Sample WorldPop GeoTIFF across 7x7 50km cell sample_pts and return population stats."""
    return sample_population_points(sample_pts, raster_path, src=src)


def compute_local_population_density_for_point(
    lat: float,
    lon: float,
    raster_path: Path,
    box_km: float = LOCAL_POP_BOX_KM,
    grid_n: int = GRID_N,
    src=None,
) -> dict | None:
    """
    Shared batch + live helper: sample WorldPop GeoTIFF across a tighter ~10km x 10km box
    centered on (lat, lon) using a grid_n x grid_n interior grid for Nuclear exclusion checks,
    leaving the 50km-cell population_density untouched.
    """
    if box_km == LOCAL_POP_BOX_KM:
        local_box = build_10km_cell_bounds(lat, lon)
    else:
        from geo_utils import build_box_bounds

        local_box = build_box_bounds(lat, lon, width_km=box_km, region_name=f"Local {box_km}km")
    local_pts = build_cell_sample_points(local_box, grid_n)
    return sample_population_points(local_pts, raster_path, src=src)


def main():
    data_dir = Path("/app/data")
    raster_path = ensure_worldpop_raster(data_dir / "worldpop" / "ind_pd_2020_1km_UNadj.tif")

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        print(
            f"Sampling WorldPop 2020 1km UN-adjusted raster across {GRID_N}x{GRID_N} "
            f"({GRID_N * GRID_N}-point) grid per cell for {len(cells)} cells..."
        )

        all_coords = []
        cell_ranges = []
        local_coords = []
        local_ranges = []
        for cell in cells:
            pts = build_cell_sample_points(cell, GRID_N)
            start = len(all_coords)
            all_coords.extend(pts)
            cell_ranges.append((cell, start, len(all_coords)))

            local_box = build_10km_cell_bounds(float(cell["lat"]), float(cell["lon"]))
            lpts = build_cell_sample_points(local_box, GRID_N)
            lstart = len(local_coords)
            local_coords.extend(lpts)
            local_ranges.append((lstart, len(local_coords)))

        with rasterio.open(raster_path) as src:
            print(
                f"Raster metadata: crs={src.crs}, size={src.width}x{src.height}, "
                f"res={src.res}, dtype={src.dtypes[0]}, nodata={src.nodata}, bounds={src.bounds}"
            )
            sampled_vals = [float(v[0]) for v in src.sample(all_coords)]
            local_sampled_vals = [float(v[0]) for v in src.sample(local_coords)]
            nodata = src.nodata

        updates = []
        comparisons = []
        flagged = []

        for (cell, start, end), (lstart, lend) in zip(cell_ranges, local_ranges):
            cid = cell["cell_id"]
            rname = cell["region_name"]
            prev_val = cell["population_density"]
            raw_slice = sampled_vals[start:end]
            local_raw_slice = local_sampled_vals[lstart:lend]

            stats = summarize_population_samples(raw_slice, nodata)
            if stats is None:
                raise RuntimeError(
                    f"All {len(raw_slice)} WorldPop sample points returned nodata for cell #{cid} {rname}"
                )

            local_stats = summarize_population_samples(local_raw_slice, nodata)
            local_mean_val = local_stats["population_density"] if local_stats else None

            mean_val = stats["population_density"]
            median_val = stats["worldpop_median_per_km2"]
            max_val = stats["worldpop_max_per_km2"]
            min_val = stats["worldpop_min_per_km2"]
            valid_count = stats["valid_samples"]
            nodata_count = stats["nodata_samples"]

            delta = round(mean_val - prev_val, 2) if prev_val is not None else None
            rel_err = (
                abs(mean_val - prev_val) / prev_val
                if prev_val is not None and prev_val > 0
                else None
            )
            is_large_diff = (
                delta is not None
                and (abs(delta) >= 100.0 or (rel_err is not None and rel_err >= 0.5))
            )

            updates.append((mean_val, local_mean_val, cid))
            comparisons.append(
                {
                    "cell_id": cid,
                    "region_name": rname,
                    "previous_estimate_per_km2": prev_val,
                    "worldpop_mean_per_km2": mean_val,
                    "worldpop_local_10km_per_km2": local_mean_val,
                    "worldpop_median_per_km2": median_val,
                    "worldpop_min_per_km2": min_val,
                    "worldpop_max_per_km2": max_val,
                    "valid_samples": valid_count,
                    "nodata_samples": nodata_count,
                    "local_10km_valid_samples": local_stats["valid_samples"] if local_stats else 0,
                    "delta_per_km2": delta,
                    "large_estimate_error": is_large_diff,
                }
            )
            if is_large_diff:
                flagged.append((cid, rname, prev_val, mean_val, delta))

            prev_str = f"{prev_val:7.1f}" if prev_val is not None else "   None"
            loc_str = f"{local_mean_val:7.2f}" if local_mean_val is not None else "   None"
            flag_str = "  [LARGE DIFF]" if is_large_diff else ""
            print(
                f"  #{cid:2d} {rname[:42]:42s} | prev={prev_str} -> 50km={mean_val:7.2f} | 10km={loc_str}/km2 "
                f"(valid={valid_count:2d}/{len(raw_slice)}){flag_str}"
            )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET population_density = %s,
                    population_density_local_10km = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        (data_dir / "population_comparison.json").write_text(
            json.dumps(comparisons, indent=2), encoding="utf-8"
        )

        over_150_50km = [c for c in comparisons if c["worldpop_mean_per_km2"] > 150.0]
        over_150_10km = [
            c
            for c in comparisons
            if c["worldpop_local_10km_per_km2"] is not None
            and c["worldpop_local_10km_per_km2"] > 150.0
        ]
        print(
            f"\nUpdated population_density & population_density_local_10km for {len(updates)}/{len(cells)} cells. "
            f"Cells > 150/km2: 50km={len(over_150_50km)}, 10km={len(over_150_10km)} | "
            f"Flagged estimate errors: {len(flagged)}"
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
