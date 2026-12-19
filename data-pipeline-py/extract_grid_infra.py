import json
from pathlib import Path

import geopandas as gpd
import shapely

from db import fetch_grid_cells, get_connection
from geo_utils import DEFAULT_GRID_N, build_cell_sample_points, geodesic_min_grid_distance

GRID_N = DEFAULT_GRID_N
SEARCH_RADII_DEG = (0.5, 1.5, 3.0, 10.0)


def compute_grid_infra_from_gdf(
    cell: dict, sample_pts: list, gdf: gpd.GeoDataFrame, pad_deg: float = 0.5
) -> dict:
    """Compute 7x7 minimum geodesic distance from sample_pts to nearest power=line or substation in gdf."""
    dist_km, nearest_row, _ = geodesic_min_grid_distance(cell, sample_pts, gdf, pad_deg=pad_deg)
    return {
        "dist_km": round(float(dist_km), 2),
        "feature_kind": str(nearest_row["feature_kind"]),
        "osm_id": str(nearest_row["osm_id"]),
        "line_count": int((gdf["feature_kind"] == "power=line").sum()),
        "substation_count": int((gdf["feature_kind"] == "power=substation").sum()),
    }


def query_local_grid_infra_gdf(
    conn, cell: dict, pad_deg: float
) -> gpd.GeoDataFrame:
    """Query pre-ingested PostGIS grid_infrastructure table using GiST spatial envelope filter."""
    minx = float(cell["minx"]) - pad_deg
    miny = float(cell["miny"]) - pad_deg
    maxx = float(cell["maxx"]) + pad_deg
    maxy = float(cell["maxy"]) + pad_deg

    sql = """
        SELECT osm_id, feature_kind, ST_AsBinary(geom) AS wkb_geom
        FROM grid_infrastructure
        WHERE geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326);
    """
    with conn.cursor() as cur:
        cur.execute(sql, (minx, miny, maxx, maxy))
        rows = cur.fetchall()

    if not rows:
        return gpd.GeoDataFrame(
            columns=["osm_id", "feature_kind", "geometry"],
            geometry="geometry",
            crs="EPSG:4326",
        )

    geoms = shapely.from_wkb([bytes(r[2]) for r in rows])
    return gpd.GeoDataFrame(
        {
            "osm_id": [r[0] for r in rows],
            "feature_kind": [r[1] for r in rows],
        },
        geometry=geoms,
        crs="EPSG:4326",
    )


def query_nearest_knn_fallback(conn, cell: dict, limit: int = 25) -> gpd.GeoDataFrame:
    """GiST KNN fallback if no grid feature exists within +/-10 deg (e.g. far offshore islands)."""
    sql = """
        SELECT osm_id, feature_kind, ST_AsBinary(geom) AS wkb_geom
        FROM grid_infrastructure
        ORDER BY geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)
        LIMIT %s;
    """
    with conn.cursor() as cur:
        cur.execute(sql, (float(cell["lon"]), float(cell["lat"]), limit))
        rows = cur.fetchall()

    if not rows:
        return gpd.GeoDataFrame(
            columns=["osm_id", "feature_kind", "geometry"],
            geometry="geometry",
            crs="EPSG:4326",
        )

    geoms = shapely.from_wkb([bytes(r[2]) for r in rows])
    return gpd.GeoDataFrame(
        {
            "osm_id": [r[0] for r in rows],
            "feature_kind": [r[1] for r in rows],
        },
        geometry=geoms,
        crs="EPSG:4326",
    )


def extract_grid_infra_for_cell(
    cell: dict,
    sample_pts: list | None = None,
    conn=None,
    grid_n: int = GRID_N,
) -> dict:
    """
    Shared batch + live entrypoint: query local PostGIS grid_infrastructure table
    (expanding GiST bbox only if empty) and compute exact 7x7 minimum geodesic distance
    via compute_grid_infra_from_gdf().
    """
    pts = sample_pts if sample_pts is not None else build_cell_sample_points(cell, grid_n)
    owns_conn = conn is None
    db_conn = conn or get_connection()

    try:
        used_radius = SEARCH_RADII_DEG[0]
        gdf = gpd.GeoDataFrame()

        for radius in SEARCH_RADII_DEG:
            used_radius = radius
            gdf = query_local_grid_infra_gdf(db_conn, cell, pad_deg=radius)
            if not gdf.empty:
                break

        if gdf.empty:
            used_radius = 180.0
            gdf = query_nearest_knn_fallback(db_conn, cell)

        if gdf.empty:
            raise RuntimeError(
                "PostGIS grid_infrastructure table is empty; run ingest_osm_grid.py first."
            )

        res = compute_grid_infra_from_gdf(cell, pts, gdf, pad_deg=used_radius)
        return {
            "cell": cell,
            **res,
            "search_radius_deg": used_radius,
            "status": "ok (local PostGIS grid_infrastructure)",
        }
    finally:
        if owns_conn:
            db_conn.close()


def main():
    data_dir = Path("/app/data")
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM grid_infrastructure;")
            total_features = cur.fetchone()[0]
        if total_features == 0:
            raise RuntimeError(
                "grid_infrastructure has 0 rows. Run ingest_osm_grid.py first."
            )

        cells = fetch_grid_cells(conn)
        print(
            f"Querying local PostGIS grid_infrastructure ({total_features:,} indexed features) "
            f"across {len(cells)} cells ({GRID_N}x{GRID_N} grid min distance)..."
        )

        updates = []
        comparisons = []
        for cell in cells:
            cid = cell["cell_id"]
            rname = cell["region_name"]
            prev_km = cell["grid_infra_distance_km"]
            city_km = cell["major_city_distance_km"]
            res = extract_grid_infra_for_cell(cell, conn=conn, grid_n=GRID_N)
            dist_km = res["dist_km"]

            updates.append((dist_km, cid))
            delta_km = (
                round(dist_km - prev_km, 2)
                if (dist_km is not None and prev_km is not None)
                else None
            )
            comparisons.append(
                {
                    "cell_id": cid,
                    "region_name": rname,
                    "previous_grid_km": prev_km,
                    "local_osm_grid_km": dist_km,
                    "delta_km": delta_km,
                    "nearest_feature_kind": res["feature_kind"],
                    "nearest_osm_id": res["osm_id"],
                    "line_count_in_box": res["line_count"],
                    "substation_count_in_box": res["substation_count"],
                    "search_radius_deg": res["search_radius_deg"],
                    "major_city_distance_km": round(float(city_km), 2)
                    if city_km is not None
                    else None,
                    "status": res["status"],
                }
            )
            prev_str = f"{prev_km:6.2f}" if prev_km is not None else "  None"
            city_str = f"{city_km:6.1f}" if city_km is not None else "  None"
            print(
                f"  #{cid:2d} {rname[:42]:42s} | prev={prev_str} -> local={dist_km:6.2f} km "
                f"({res['feature_kind']:16s}, ±{res['search_radius_deg']}°: "
                f"{res['line_count']:4d}L/{res['substation_count']:4d}S | city={city_str})"
            )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET grid_infra_distance_km = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        (data_dir / "grid_infra_local_comparison.json").write_text(
            json.dumps(comparisons, indent=2), encoding="utf-8"
        )

        dists = sorted(c["local_osm_grid_km"] for c in comparisons)
        print(
            f"\nUpdated grid_infra_distance_km for {len(updates)}/{len(cells)} cells from local PostGIS | "
            f"min={dists[0]:.2f} km, median={dists[len(dists)//2]:.2f} km, max={dists[-1]:.2f} km"
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
