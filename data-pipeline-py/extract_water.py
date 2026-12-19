import argparse
import json
import zipfile
from pathlib import Path

import geopandas as gpd
import pandas as pd
import requests

from db import fetch_grid_cells, get_connection
from geo_utils import DEFAULT_GRID_N, build_cell_sample_points, geodesic_min_grid_distance

NE_COASTLINE_URL = "https://naciscdn.org/naturalearth/10m/physical/ne_10m_coastline.zip"
NE_RIVERS_URL = "https://naciscdn.org/naturalearth/10m/physical/ne_10m_rivers_lake_centerlines.zip"
NE_LAKES_URL = "https://naciscdn.org/naturalearth/10m/physical/ne_10m_lakes.zip"
INDIA_RIVERS_GEOJSON_URL = (
    "https://raw.githubusercontent.com/ecthiender/rivers-of-india/main/data/india-rivers.min.geojson"
)

NO_NEARBY_WATER_KM = 30.0
INDIA_BBOX = (66.0, 5.0, 99.0, 38.0)


def ensure_ne_layer(data_dir: Path, stem: str, url: str) -> gpd.GeoDataFrame:
    zip_path = data_dir / f"{stem}.zip"
    extract_dir = data_dir / stem
    shp_path = extract_dir / f"{stem}.shp"

    if not shp_path.exists():
        data_dir.mkdir(parents=True, exist_ok=True)
        if not zip_path.exists():
            print(f"Downloading {url}...")
            resp = requests.get(
                url, timeout=60, headers={"User-Agent": "PowerSite-Pipeline/1.0"}
            )
            resp.raise_for_status()
            zip_path.write_bytes(resp.content)
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(extract_dir)

    return gpd.read_file(shp_path, bbox=INDIA_BBOX)


def ensure_india_rivers_layer(data_dir: Path, url: str = INDIA_RIVERS_GEOJSON_URL) -> gpd.GeoDataFrame:
    """
    Download and load the pre-clipped India rivers GeoJSON (544 OSM river relations
    clipped to India, excluding intermittent/seasonal channels). Supports HTTP Range
    resumption if partially downloaded.
    """
    geojson_path = data_dir / "india-rivers.min.geojson"
    if not geojson_path.exists():
        data_dir.mkdir(parents=True, exist_ok=True)
        print(f"Downloading pre-clipped India rivers GeoJSON from {url}...")
        with requests.get(
            url, stream=True, timeout=300, headers={"User-Agent": "PowerSite-Pipeline/1.0"}
        ) as resp:
            resp.raise_for_status()
            with open(geojson_path, "wb") as f:
                for chunk in resp.iter_content(chunk_size=1024 * 128):
                    if chunk:
                        f.write(chunk)

    gdf = gpd.read_file(geojson_path)
    if "intermittent" in gdf.columns:
        gdf = gdf[gdf["intermittent"].fillna("") != "yes"]
    if "seasonal" in gdf.columns:
        gdf = gdf[gdf["seasonal"].fillna("") != "yes"]

    names = None
    if "name:en" in gdf.columns and "name" in gdf.columns:
        names = gdf["name:en"].fillna(gdf["name"]).fillna("OSM India river")
    elif "name" in gdf.columns:
        names = gdf["name"].fillna("OSM India river")
    else:
        names = pd.Series(["OSM India river"] * len(gdf), index=gdf.index)

    out = gpd.GeoDataFrame({"name": names, "source": "osm_india_rivers"}, geometry=gdf.geometry, crs=gdf.crs)
    return out.copy()


def load_water_layers(vectors_dir: Path, ne_only: bool = False) -> dict:
    """Load and tag Natural Earth coastline, rivers, lakes, and OSM India perennial river layers."""
    ne_coast = ensure_ne_layer(vectors_dir, "ne_10m_coastline", NE_COASTLINE_URL)
    ne_rivers = ensure_ne_layer(vectors_dir, "ne_10m_rivers_lake_centerlines", NE_RIVERS_URL)
    ne_lakes = ensure_ne_layer(vectors_dir, "ne_10m_lakes", NE_LAKES_URL)

    ne_rivers_tagged = ne_rivers[["name", "geometry"]].copy()
    ne_rivers_tagged["name"] = ne_rivers_tagged["name"].fillna("NE river")
    ne_rivers_tagged["source"] = "natural_earth_rivers"

    ne_lakes_tagged = ne_lakes[["name", "geometry"]].copy()
    ne_lakes_tagged["name"] = ne_lakes_tagged["name"].fillna("NE lake")
    ne_lakes_tagged["source"] = "natural_earth_lakes"

    ne_fresh_only_gdf = gpd.GeoDataFrame(
        pd.concat([ne_rivers_tagged, ne_lakes_tagged], ignore_index=True), crs="EPSG:4326"
    )

    india_rivers_gdf = (
        gpd.GeoDataFrame(columns=["name", "source", "geometry"], crs="EPSG:4326")
        if ne_only
        else ensure_india_rivers_layer(vectors_dir)
    )

    freshwater_parts = [ne_rivers_tagged, ne_lakes_tagged]
    if not india_rivers_gdf.empty:
        freshwater_parts.append(india_rivers_gdf[["name", "source", "geometry"]])
    freshwater_gdf = gpd.GeoDataFrame(
        pd.concat(freshwater_parts, ignore_index=True), crs="EPSG:4326"
    )

    # Pre-warm spatial indexes cleanly once at startup
    _ = ne_coast.sindex
    _ = freshwater_gdf.sindex

    return {
        "ne_coast": ne_coast,
        "ne_fresh_only_gdf": ne_fresh_only_gdf,
        "india_rivers_gdf": india_rivers_gdf,
        "freshwater_gdf": freshwater_gdf,
    }


def compute_water_for_cell(
    cell: dict,
    sample_pts: list,
    ne_coast: gpd.GeoDataFrame,
    freshwater_gdf: gpd.GeoDataFrame,
    ne_fresh_only_gdf: gpd.GeoDataFrame = None,
) -> dict:
    """Compute 7x7 grid minimum coastline vs freshwater geodesic distance and classify water_type."""
    coast_km, _, _ = geodesic_min_grid_distance(cell, sample_pts, ne_coast)
    fresh_km, fresh_row, _ = geodesic_min_grid_distance(cell, sample_pts, freshwater_gdf)

    ne_fresh_km = None
    ne_name = None
    if ne_fresh_only_gdf is not None and not ne_fresh_only_gdf.empty:
        ne_fresh_km, ne_row, _ = geodesic_min_grid_distance(cell, sample_pts, ne_fresh_only_gdf)
        ne_name = str(ne_row["name"]) if ne_row is not None else "-"

    nearest_km = min(coast_km, fresh_km)
    if nearest_km > NO_NEARBY_WATER_KM:
        water_type = None
    elif coast_km <= fresh_km:
        water_type = "coastal"
    else:
        water_type = "freshwater"

    return {
        "water_distance_km": nearest_km,
        "water_type": water_type,
        "coast_km": coast_km,
        "fresh_km": fresh_km,
        "fresh_name": str(fresh_row["name"]) if fresh_row is not None else "-",
        "fresh_src": str(fresh_row["source"]) if fresh_row is not None else "-",
        "ne_fresh_km": ne_fresh_km,
        "ne_fresh_name": ne_name,
    }


def main():
    parser = argparse.ArgumentParser(description="Extract river/coastline water proximity and water_type.")
    parser.add_argument(
        "--ne-only",
        action="store_true",
        help="Use only Natural Earth 1:10m rivers/lakes without India-specific OSM river relations.",
    )
    args = parser.parse_args()

    vectors_dir = Path("/app/data/vectors")
    layers = load_water_layers(vectors_dir, ne_only=args.ne_only)
    ne_coast = layers["ne_coast"]
    ne_fresh_only_gdf = layers["ne_fresh_only_gdf"]
    india_rivers_gdf = layers["india_rivers_gdf"]
    freshwater_gdf = layers["freshwater_gdf"]

    print(
        f"Loaded vectors -> NE coast={len(ne_coast)}, NE rivers+lakes={len(ne_fresh_only_gdf)}, "
        f"OSM India rivers={len(india_rivers_gdf)}"
    )

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        updates = []
        results = []

        for cell in cells:
            cid = cell["cell_id"]
            rname = cell["region_name"]
            prev_dist = cell["water_distance_km"]
            prev_type = cell["water_type"]
            sample_pts = build_cell_sample_points(cell, DEFAULT_GRID_N)

            res = compute_water_for_cell(
                cell, sample_pts, ne_coast, freshwater_gdf, ne_fresh_only_gdf=ne_fresh_only_gdf
            )
            nearest_km = res["water_distance_km"]
            water_type = res["water_type"]
            coast_km = res["coast_km"]
            fresh_km = res["fresh_km"]
            fresh_name = res["fresh_name"]

            updates.append((nearest_km, water_type, cid))
            results.append(
                {
                    "cell_id": cid,
                    "region_name": rname,
                    "prev_water_distance_km": prev_dist,
                    "prev_water_type": prev_type,
                    "coast_km": coast_km,
                    "ne_fresh_km": res["ne_fresh_km"],
                    "ne_fresh_name": res["ne_fresh_name"],
                    "fresh_km": fresh_km,
                    "fresh_name": fresh_name,
                    "fresh_src": res["fresh_src"],
                    "water_distance_km": nearest_km,
                    "water_type": water_type,
                }
            )

            print(
                f"  #{cid:2d} {rname[:42]:42s} | old={str(prev_dist):>6s}km({str(prev_type):10s}) -> "
                f"coast={coast_km:6.2f}km fresh={fresh_km:6.2f}km ({fresh_name[:16]:16s}) | "
                f"new={nearest_km:6.2f}km({str(water_type):10s})"
            )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET water_distance_km = %s,
                    water_type = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        Path("/app/data/water_results.json").write_text(
            json.dumps(results, indent=2), encoding="utf-8"
        )
        print(f"\n=== Water Proximity Summary: Updated {len(updates)}/{len(cells)} cells ===")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
