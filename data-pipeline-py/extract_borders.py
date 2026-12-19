import json
import zipfile
from pathlib import Path

import geopandas as gpd
import requests

from db import fetch_grid_cells, get_connection
from geo_utils import geodesic_nearest

NE_BOUNDARIES_URL = "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_boundary_lines_land.zip"


def ensure_boundaries_shapefile(data_dir: Path) -> Path:
    zip_path = data_dir / "ne_10m_admin_0_boundary_lines_land.zip"
    extract_dir = data_dir / "ne_10m_admin_0_boundary_lines_land"
    shp_path = extract_dir / "ne_10m_admin_0_boundary_lines_land.shp"

    if not shp_path.exists():
        data_dir.mkdir(parents=True, exist_ok=True)
        if not zip_path.exists():
            print(f"Downloading {NE_BOUNDARIES_URL}...")
            resp = requests.get(
                NE_BOUNDARIES_URL,
                timeout=60,
                headers={"User-Agent": "PowerSite-Pipeline/1.0"},
            )
            resp.raise_for_status()
            zip_path.write_bytes(resp.content)
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(extract_dir)

    return shp_path


def load_india_borders(vectors_dir: Path) -> gpd.GeoDataFrame:
    """Load Natural Earth 1:10m international land-border / control segments bordering India."""
    shp_path = ensure_boundaries_shapefile(vectors_dir)
    all_bounds = gpd.read_file(shp_path, bbox=(66.0, 5.0, 99.0, 38.0))
    india_borders = all_bounds[
        (all_bounds["ADM0_A3_L"] == "IND") | (all_bounds["ADM0_A3_R"] == "IND")
    ].copy()
    if india_borders.empty:
        raise RuntimeError("No India international boundary segments found in shapefile.")
    _ = india_borders.sindex
    return india_borders


def geodesic_distance_to_lines_km(lon: float, lat: float, lines_gdf: gpd.GeoDataFrame):
    """
    Compute exact WGS84 ellipsoidal geodesic distance (km) from (lon, lat)
    to the nearest India land-border segment and identify the neighboring state.
    """
    dist_km, nearest_row = geodesic_nearest(lon, lat, lines_gdf)
    neighbor = (
        nearest_row["ADM0_RIGHT"]
        if nearest_row["ADM0_A3_L"] == "IND"
        else nearest_row["ADM0_LEFT"]
    )
    return dist_km, str(neighbor)


def compute_border_for_point(lon: float, lat: float, india_borders: gpd.GeoDataFrame) -> dict:
    """Return border_distance_km and nearest border label for a point."""
    dist_km, neighbor = geodesic_distance_to_lines_km(lon, lat, india_borders)
    return {
        "border_distance_km": dist_km,
        "nearest_border": f"IND-{neighbor}",
    }


def main():
    vectors_dir = Path("/app/data/vectors")
    india_borders = load_india_borders(vectors_dir)

    print(
        f"Loaded {len(india_borders)} Natural Earth 1:10m international land border / control segments for India."
    )

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        updates = []
        records = []

        for cell in cells:
            cid = cell["cell_id"]
            rname = cell["region_name"]
            old_val = cell["border_distance_km"]
            lat = float(cell["lat"])
            lon = float(cell["lon"])

            res = compute_border_for_point(lon, lat, india_borders)
            dist_km = res["border_distance_km"]
            nearest_border = res["nearest_border"]
            updates.append((dist_km, cid))
            records.append(
                {
                    "cell_id": cid,
                    "region_name": rname,
                    "old_border_distance_km": old_val,
                    "border_distance_km": dist_km,
                    "nearest_border": nearest_border,
                }
            )
            print(
                f"  #{cid:2d} {rname:58s}: old={str(old_val):>6s} -> new={dist_km:7.2f} km (nearest: {nearest_border})"
            )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET border_distance_km = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        Path("/app/data/border_results.json").write_text(
            json.dumps(records, indent=2), encoding="utf-8"
        )
        print(f"\n=== Border Distance Summary: Updated {len(updates)}/{len(cells)} cells ===")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
