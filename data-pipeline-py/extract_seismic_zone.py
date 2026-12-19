import json
import urllib.request
from pathlib import Path

import geopandas as gpd
from shapely.geometry import Point

from db import fetch_grid_cells, get_connection
from geo_utils import geodesic_nearest

SEISMIC_SHP_URL = (
    "https://data.bharatlas.com/environment/seismic/Seismic_Zones.057103db.shp.zip"
)

ZONE_LABEL_TO_INT = {
    "Seismic Zone-I": 1,
    "Seismic Zone-II": 2,
    "Seismic Zone-III": 3,
    "Seismic Zone-IV": 4,
    "Seismic Zone-V": 5,
}


def ensure_seismic_shapefile(shp_path: Path) -> Path:
    """Download BharAtlas / data.gov.in BIS IS 1893:2016 shapefile if absent."""
    if shp_path.exists() and shp_path.stat().st_size > 1_000_000:
        return shp_path

    shp_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading BIS IS 1893:2016 seismic shapefile from {SEISMIC_SHP_URL}...")
    req = urllib.request.Request(
        SEISMIC_SHP_URL, headers={"User-Agent": "PowerSite-DataPipeline/1.0"}
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        shp_path.write_bytes(resp.read())
    return shp_path


def load_seismic_zones(shp_path: Path) -> gpd.GeoDataFrame:
    """Load and clean BIS IS 1893:2016 seismic hazard polygons (Zones II-V)."""
    gdf = gpd.read_file(shp_path)
    total_rows = len(gdf)
    gdf = gdf[gdf["seismic_zo"].notna()].copy()
    gdf["zone_num"] = gdf["seismic_zo"].map(ZONE_LABEL_TO_INT)
    if gdf["zone_num"].isna().any():
        unknown = gdf[gdf["zone_num"].isna()]["seismic_zo"].unique().tolist()
        raise ValueError(f"Unmapped seismic zone label(s): {unknown}")
    gdf["zone_num"] = gdf["zone_num"].astype(int)

    if gdf.crs is None:
        gdf = gdf.set_crs("EPSG:4326")
    elif str(gdf.crs) != "EPSG:4326":
        gdf = gdf.to_crs("EPSG:4326")

    # Repair any minor topology artifacts so point-in-polygon is robust
    invalid_mask = ~gdf.geometry.is_valid
    if invalid_mask.any():
        gdf.loc[invalid_mask, "geometry"] = gdf.loc[invalid_mask, "geometry"].buffer(0)

    print(
        f"Loaded {len(gdf)}/{total_rows} labeled BIS IS 1893:2016 polygons "
        f"(excluded {total_rows - len(gdf)} null slivers; zones={sorted(gdf['zone_num'].unique().tolist())})."
    )
    _ = gdf.sindex
    return gdf


def compute_seismic_zone_for_point(lon: float, lat: float, zones_gdf: gpd.GeoDataFrame, sindex=None) -> dict:
    """Resolve BIS IS 1893:2016 seismic zone for (lon, lat) via point-in-polygon with nearest fallback."""
    if sindex is None:
        sindex = zones_gdf.sindex
    pt = Point(lon, lat)
    cand_idx = list(sindex.intersection(pt.bounds))
    matches = zones_gdf.iloc[cand_idx]
    matches = matches[matches.geometry.covers(pt)]

    if not matches.empty:
        chosen = matches.sort_values("zone_num", ascending=False).iloc[0]
        new_zone = int(chosen["zone_num"])
        method = "centroid_pip"
        dist_km = 0.0
    else:
        dist_km, chosen = geodesic_nearest(lon, lat, zones_gdf)
        new_zone = int(chosen["zone_num"])
        method = f"nearest_polygon ({dist_km} km)"

    return {
        "seismic_zone": new_zone,
        "bis_zone_label": str(chosen["seismic_zo"]),
        "intensity_label": str(chosen["intensity_"]),
        "lookup_method": method,
        "nearest_poly_km": float(dist_km) if dist_km is not None else 0.0,
    }


def main():
    data_dir = Path("/app/data")
    shp_path = ensure_seismic_shapefile(data_dir / "seismic" / "Seismic_Zones.shp.zip")
    zones_gdf = load_seismic_zones(shp_path)
    sindex = zones_gdf.sindex

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        print(f"Running centroid point-in-polygon lookup against BIS IS 1893:2016 polygons for {len(cells)} cells...")

        updates = []
        comparisons = []
        changed = []

        for cell in cells:
            cid = cell["cell_id"]
            rname = cell["region_name"]
            prev_zone = cell["seismic_zone"]
            lon, lat = float(cell["lon"]), float(cell["lat"])
            seis_res = compute_seismic_zone_for_point(lon, lat, zones_gdf, sindex=sindex)
            new_zone = seis_res["seismic_zone"]
            method = seis_res["lookup_method"]
            dist_km = seis_res["nearest_poly_km"]
            zone_label = seis_res["bis_zone_label"]
            intensity = seis_res["intensity_label"]

            updates.append((new_zone, cid))
            was_excl = prev_zone is not None and int(prev_zone) >= 4
            now_excl = new_zone >= 4
            excl_changed = was_excl != now_excl

            if prev_zone != new_zone:
                changed.append((cid, rname, prev_zone, new_zone, method, excl_changed))

            comparisons.append(
                {
                    "cell_id": cid,
                    "region_name": rname,
                    "centroid_lat": round(lat, 4),
                    "centroid_lon": round(lon, 4),
                    "previous_estimate_zone": prev_zone,
                    "bis_zone": new_zone,
                    "bis_zone_label": zone_label,
                    "intensity_label": intensity,
                    "lookup_method": method,
                    "nearest_poly_km": dist_km,
                    "nuclear_excl_before": was_excl,
                    "nuclear_excl_after": now_excl,
                    "nuclear_excl_changed": excl_changed,
                }
            )

            flag = " [CHANGED]" if prev_zone != new_zone else ""
            if excl_changed:
                flag += " [NUCLEAR >=4 FLIP!]"
            print(
                f"  #{cid:2d} {rname[:46]:46s} | prev={str(prev_zone):>4s} -> Zone {new_zone} "
                f"({zone_label:16s}, {method}){flag}"
            )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET seismic_zone = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        (data_dir / "seismic_zone_comparison.json").write_text(
            json.dumps(comparisons, indent=2), encoding="utf-8"
        )

        print(
            f"\nUpdated seismic_zone for {len(updates)}/{len(cells)} cells | "
            f"Changed vs regional estimate: {len(changed)} | "
            f"Cells in Zone >= 4 (Nuclear hard-excluded): {sum(1 for c in comparisons if c['nuclear_excl_after'])}"
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
