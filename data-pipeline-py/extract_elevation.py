import json
import math
from pathlib import Path

import rasterio

from db import fetch_grid_cells, get_connection

DEFAULT_SRTM_PATH = Path("/app/data/srtm/india_srtm_90m.tif")
OFFSET_KM = 1.0


def ensure_local_srtm(raster_path: Path = DEFAULT_SRTM_PATH) -> Path:
    """Verify the pre-cached local India SRTM 90m GeoTIFF exists on disk."""
    if not raster_path.exists() or raster_path.stat().st_size < 1_000_000:
        raise FileNotFoundError(
            f"Local India SRTM elevation raster not found at {raster_path}. "
            "Run build_local_srtm.py first to cache it locally."
        )
    return raster_path


def is_valid_elevation(val: float, nodata) -> bool:
    if val is None or not math.isfinite(val):
        return False
    if nodata is not None and math.isclose(val, float(nodata), rel_tol=1e-6, abs_tol=1e-6):
        return False
    if val <= -500.0:
        return False
    return True


def build_cardinal_sample_points(lat: float, lon: float) -> list[tuple[float, float]]:
    """
    Build [center, north, south, east, west] (lon, lat) pairs using 1 km cardinal
    offsets, matching the original gradient slope methodology across India.
    """
    delta_lat = OFFSET_KM / 111.32
    cos_lat = max(math.cos(math.radians(lat)), 1e-6)
    delta_lon = OFFSET_KM / (111.32 * cos_lat)

    return [
        (lon, lat),
        (lon, round(lat + delta_lat, 6)),
        (lon, round(lat - delta_lat, 6)),
        (round(lon + delta_lon, 6), lat),
        (round(lon - delta_lon, 6), lat),
    ]


def extract_elevation_from_src(src, lat: float, lon: float) -> dict:
    """Shared local SRTM sampling + 1km cardinal max-slope calculation used by batch and live paths."""
    # Canonicalize to 6 decimal places (~0.11m) so PostGIS centroid floats and JSON
    # requests land on identical raster pixel boundaries at exact degree ticks.
    lat = round(float(lat), 6)
    lon = round(float(lon), 6)
    pts = build_cardinal_sample_points(lat, lon)
    raw_vals = [float(v[0]) for v in src.sample(pts)]
    nodata = src.nodata

    center_elev = raw_vals[0]
    if not is_valid_elevation(center_elev, nodata):
        raise ValueError(f"Center elevation missing/ocean in local SRTM at ({lat}, {lon})")

    slopes_deg = []
    for nbr in raw_vals[1:]:
        if is_valid_elevation(nbr, nodata):
            rise_m = abs(nbr - center_elev)
            slopes_deg.append(math.degrees(math.atan(rise_m / (OFFSET_KM * 1000.0))))

    if not slopes_deg:
        raise ValueError(f"All 4 cardinal neighbor elevations null around ({lat}, {lon})")

    return {
        "elevation": round(float(center_elev), 2),
        "slope": round(max(slopes_deg), 2),
        "valid_neighbors": len(slopes_deg),
    }


def extract_elevation_and_slope_for_point(
    lat: float, lon: float, raster_path: Path = DEFAULT_SRTM_PATH
) -> dict:
    """Sample local India SRTM raster at (lat, lon) and +/-1km cardinal neighbors."""
    path = ensure_local_srtm(raster_path)
    with rasterio.open(path) as src:
        return extract_elevation_from_src(src, lat, lon)


def main():
    out_dir = Path("/app/data")
    out_dir.mkdir(parents=True, exist_ok=True)
    raster_path = ensure_local_srtm(DEFAULT_SRTM_PATH)

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        print(
            f"Sampling local {raster_path.name} ({raster_path.stat().st_size / (1024 * 1024):.1f} MB) "
            f"across {len(cells)} grid cells (centroid + 1km N/S/E/W gradient slope)..."
        )

        updates = []
        comparisons = []
        with rasterio.open(raster_path) as src:
            for cell in cells:
                cid = cell["cell_id"]
                rname = cell["region_name"]
                lat = float(cell["lat"])
                lon = float(cell["lon"])
                prev_elev = cell["elevation"]
                prev_slope = cell["slope"]

                res = extract_elevation_from_src(src, lat, lon)
                new_elev = res["elevation"]
                new_slope = res["slope"]

                updates.append((new_elev, new_slope, cid))
                elev_diff = round(new_elev - float(prev_elev), 2) if prev_elev is not None else None
                slope_diff = round(new_slope - float(prev_slope), 2) if prev_slope is not None else None

                comparisons.append(
                    {
                        "cell_id": cid,
                        "region_name": rname,
                        "prev_elevation_m": prev_elev,
                        "local_elevation_m": new_elev,
                        "elev_diff_m": elev_diff,
                        "prev_slope_deg": prev_slope,
                        "local_slope_deg": new_slope,
                        "slope_diff_deg": slope_diff,
                        "valid_neighbors": res["valid_neighbors"],
                    }
                )
                print(
                    f"  #{cid:2d} {rname[:44]:44s} | elev: {str(prev_elev):>6s} -> {new_elev:6.1f} m "
                    f"(Δ={elev_diff:+6.1f}) | slope: {str(prev_slope):>5s} -> {new_slope:5.2f}° (Δ={slope_diff:+5.2f}°)"
                )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET elevation = %s,
                    slope = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        (out_dir / "elevation_local_comparison.json").write_text(
            json.dumps(comparisons, indent=2), encoding="utf-8"
        )
        print(f"\nUpdated elevation & slope for {len(updates)}/{len(cells)} cells from local SRTM 90m.")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
