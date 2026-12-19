from collections import Counter
import json
import math
from pathlib import Path

import rasterio

from db import fetch_grid_cells, get_connection
from geo_utils import DEFAULT_GRID_N, build_cell_sample_points

WORLDCOVER_BASE_URL = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map"
DEFAULT_WORLDCOVER_PATH = Path("/app/data/worldcover/india_worldcover_40m.tif")
GRID_N = DEFAULT_GRID_N  # 7x7 = 49 evenly-spaced sample points across each ~50km polygon

WORLDCOVER_CLASS_NAMES = {
    10: "Tree cover",
    20: "Shrubland",
    30: "Grassland",
    40: "Cropland",
    50: "Built-up",
    60: "Bare / sparse vegetation",
    70: "Snow and ice",
    80: "Permanent water bodies",
    90: "Herbaceous wetland",
    95: "Mangroves",
    100: "Moss and lichen",
}

WORLDCOVER_TO_POWERSITE = {
    10: "forest",
    20: "scrub",
    30: "grassland",
    40: "cropland",
    50: "urban",
    60: "barren",
    70: "snow_ice",
    80: "water",
    90: "wetland",
    95: "wetland",
    100: "scrub",
}


def worldcover_tile_name(lat: float, lon: float) -> str:
    """Return ESA WorldCover 3x3 degree tile code for (lat, lon), e.g. N24E078."""
    lat_sw = int(math.floor(lat / 3.0) * 3)
    lon_sw = int(math.floor(lon / 3.0) * 3)
    ns = "N" if lat_sw >= 0 else "S"
    ew = "E" if lon_sw >= 0 else "W"
    return f"{ns}{abs(lat_sw):02d}{ew}{abs(lon_sw):03d}"


def worldcover_tile_url(tile_name: str) -> str:
    return f"{WORLDCOVER_BASE_URL}/ESA_WorldCover_10m_2021_v200_{tile_name}_Map.tif"


def ensure_local_worldcover(raster_path: Path = DEFAULT_WORLDCOVER_PATH) -> Path:
    """Verify the pre-cached local India ESA WorldCover GeoTIFF exists on disk."""
    if not raster_path.exists() or raster_path.stat().st_size < 1_000_000:
        raise FileNotFoundError(
            f"Local India WorldCover raster not found at {raster_path}. "
            "Run build_local_worldcover.py first to cache it locally."
        )
    return raster_path


def resolve_land_cover_mode(hist: Counter, cell_id: int = 0, grid_n: int = GRID_N) -> dict:
    """
    Resolve PowerSite categorical land_cover_type from an ESA WorldCover sample histogram,
    dropping nodata (0) and offshore ocean water (80) on coastal cells with terrestrial land.
    """
    non_zero = Counter({code: cnt for code, cnt in hist.items() if code != 0})
    if not non_zero:
        raise RuntimeError(f"All sample points returned nodata (0) for cell #{cell_id}")

    raw_mode_code, raw_mode_cnt = non_zero.most_common(1)[0]
    terrestrial = Counter({c: cnt for c, cnt in non_zero.items() if c != 80})

    if raw_mode_code == 80 and terrestrial:
        chosen_code, chosen_cnt = terrestrial.most_common(1)[0]
        effective_total = sum(terrestrial.values())
        note = f"excluding ocean/water pixels ({hist.get(80, 0)}/{grid_n * grid_n})"
    else:
        chosen_code, chosen_cnt = raw_mode_code, raw_mode_cnt
        effective_total = sum(non_zero.values())
        note = "all non-nodata pixels"

    new_label = WORLDCOVER_TO_POWERSITE.get(chosen_code)
    if not new_label:
        raise ValueError(f"Unmapped ESA WorldCover code {chosen_code} at cell #{cell_id}")

    return {
        "land_cover_type": new_label,
        "esa_code": int(chosen_code),
        "mode_count": int(chosen_cnt),
        "effective_samples": int(effective_total),
        "nodata_0_count": int(hist.get(0, 0)),
        "water_80_count": int(hist.get(80, 0)),
        "note": note,
        "non_zero_hist": non_zero,
    }


def extract_land_cover_from_src(
    src, cell: dict, sample_pts: list | None = None, grid_n: int = GRID_N
) -> dict:
    """Shared local raster sampling + modal classification used by both batch and live paths."""
    pts = sample_pts if sample_pts is not None else build_cell_sample_points(cell, grid_n)
    hist = Counter(int(val[0]) for val in src.sample(pts))
    resolved = resolve_land_cover_mode(hist, cell_id=int(cell.get("cell_id", 0)), grid_n=grid_n)
    resolved["histogram"] = {str(k): int(v) for k, v in hist.items()}
    return resolved


def extract_land_cover_for_cell(
    cell: dict,
    sample_pts: list | None = None,
    grid_n: int = GRID_N,
    raster_path: Path = DEFAULT_WORLDCOVER_PATH,
) -> dict:
    """Sample local India ESA WorldCover raster across the cell's 7x7 grid."""
    path = ensure_local_worldcover(raster_path)
    with rasterio.open(path) as src:
        return extract_land_cover_from_src(src, cell, sample_pts=sample_pts, grid_n=grid_n)


def main():
    out_dir = Path("/app/data")
    out_dir.mkdir(parents=True, exist_ok=True)
    raster_path = ensure_local_worldcover(DEFAULT_WORLDCOVER_PATH)

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        print(
            f"Sampling local {raster_path.name} ({raster_path.stat().st_size / (1024 * 1024):.1f} MB) "
            f"across {GRID_N}x{GRID_N} ({GRID_N * GRID_N}-point) grid per cell for {len(cells)} cells..."
        )

        updates = []
        comparisons = []
        changed = []

        with rasterio.open(raster_path) as src:
            for cell in cells:
                cid = cell["cell_id"]
                rname = cell["region_name"]
                prev = cell["land_cover_type"]
                resolved = extract_land_cover_from_src(src, cell, grid_n=GRID_N)
                new_label = resolved["land_cover_type"]
                chosen_code = resolved["esa_code"]
                chosen_cnt = resolved["mode_count"]
                effective_total = resolved["effective_samples"]
                note = resolved["note"]
                non_zero = resolved["non_zero_hist"]

                updates.append((new_label, cid))
                if new_label != prev:
                    changed.append((cid, rname, prev, new_label, chosen_code, chosen_cnt, effective_total))

                readable_hist = ", ".join(
                    f"{WORLDCOVER_TO_POWERSITE.get(k, k)}({k}):{v}"
                    for k, v in non_zero.most_common(4)
                )
                comparisons.append(
                    {
                        "cell_id": cid,
                        "region_name": rname,
                        "previous_label": prev,
                        "local_mode_label": new_label,
                        "mode_esa_code": chosen_code,
                        "mode_count": chosen_cnt,
                        "effective_samples": effective_total,
                        "nodata_0_count": resolved["nodata_0_count"],
                        "water_80_count": resolved["water_80_count"],
                        "histogram": resolved["histogram"],
                    }
                )
                print(
                    f"  #{cid:2d} {rname[:46]:46s} | prev={str(prev):10s} -> local={new_label:10s} "
                    f"({chosen_cnt}/{effective_total}, {note}) | top=[{readable_hist}]"
                )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET land_cover_type = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        (out_dir / "land_cover_local_comparison.json").write_text(
            json.dumps(comparisons, indent=2), encoding="utf-8"
        )

        print("\n=== Local India WorldCover 40m Summary ===")
        print(f"Updated: {len(updates)}/{len(cells)} cells | Changed vs previous: {len(changed)}")
        for cid, rname, prev, new_label, code, cnt, tot in changed:
            print(f"  - #{cid:2d} {rname}: '{prev}' -> '{new_label}' (ESA {code}, {cnt}/{tot} samples)")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
