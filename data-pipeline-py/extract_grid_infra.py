import json
from pathlib import Path

import geopandas as gpd
import shapely

from db import fetch_grid_cells, get_connection
from geo_utils import DEFAULT_GRID_N, build_cell_sample_points, geodesic_mean_grid_distance

GRID_N = DEFAULT_GRID_N
MIN_HV_VOLTAGE_KV = 132.0
HV_NEARBY_THRESHOLD_KM = 25.0
SEARCH_RADII_DEG = (0.5, 1.5, 3.0, 10.0)


def compute_grid_infra_from_gdf(
    cell: dict, sample_pts: list, gdf: gpd.GeoDataFrame, pad_deg: float = 0.5
) -> dict:
    """
    Compute grid infrastructure distance across a 7x7 cell sample grid using ONLY
    high-voltage power=line ways (voltage_kv >= 132 kV) when a qualifying HV corridor is
    nearby (<= 25 km from any sample point), or falling back to power=substation features
    when no qualifying HV line is nearby.

    Uses the arithmetic mean across the 7x7 interior grid (consistent with WorldPop
    zonal density averaging) rather than cell minimum, because India's dense 132 kV+
    corridors and substations intersect almost every 2,500 km2 box near a corner.
    """
    if gdf.empty:
        raise ValueError("Cannot compute grid infrastructure distance from empty GeoDataFrame")

    if "voltage_kv" in gdf.columns:
        voltage_series = gdf["voltage_kv"].fillna(0.0)
        hv_lines = gdf[(gdf["feature_kind"] == "power=line") & (voltage_series >= MIN_HV_VOLTAGE_KV)]
    else:
        hv_lines = gdf.iloc[0:0]

    substations = gdf[gdf["feature_kind"] == "power=substation"]

    hv_mean_km, hv_min_km, hv_nearest_row, _ = (
        geodesic_mean_grid_distance(cell, sample_pts, hv_lines, pad_deg=pad_deg)
        if not hv_lines.empty
        else (None, None, None, None)
    )

    if hv_min_km is not None and hv_min_km <= HV_NEARBY_THRESHOLD_KM:
        mean_km = hv_mean_km
        min_km = hv_min_km
        nearest_row = hv_nearest_row
        selection_mode = "hv_line_132kv_plus"
    elif not substations.empty:
        sub_mean_km, sub_min_km, sub_nearest_row, _ = geodesic_mean_grid_distance(
            cell, sample_pts, substations, pad_deg=pad_deg
        )
        mean_km = sub_mean_km
        min_km = sub_min_km
        nearest_row = sub_nearest_row
        selection_mode = "substation_fallback"
    elif hv_mean_km is not None:
        mean_km = hv_mean_km
        min_km = hv_min_km
        nearest_row = hv_nearest_row
        selection_mode = "hv_line_distant_fallback"
    else:
        raise ValueError(
            "No qualifying HV line (voltage_kv >= 132) or power=substation features found in gdf"
        )

    raw_voltage = nearest_row.get("voltage_kv") if nearest_row is not None else None
    nearest_voltage_kv = (
        round(float(raw_voltage), 2)
        if raw_voltage is not None and raw_voltage == raw_voltage
        else None
    )

    return {
        "dist_km": round(float(mean_km), 2),
        "min_dist_km": round(float(min_km), 2),
        "selection_mode": selection_mode,
        "feature_kind": str(nearest_row["feature_kind"]),
        "osm_id": str(nearest_row["osm_id"]),
        "nearest_voltage_kv": nearest_voltage_kv,
        "line_count": int(len(hv_lines)),
        "substation_count": int(len(substations)),
    }


def _rows_to_grid_gdf(rows: list) -> gpd.GeoDataFrame:
    if not rows:
        return gpd.GeoDataFrame(
            columns=["osm_id", "feature_kind", "voltage_kv", "geometry"],
            geometry="geometry",
            crs="EPSG:4326",
        )

    geoms = shapely.from_wkb([bytes(r[3]) for r in rows])
    return gpd.GeoDataFrame(
        {
            "osm_id": [r[0] for r in rows],
            "feature_kind": [r[1] for r in rows],
            "voltage_kv": [r[2] for r in rows],
        },
        geometry=geoms,
        crs="EPSG:4326",
    )


def query_local_grid_infra_gdf(
    conn, cell: dict, pad_deg: float
) -> gpd.GeoDataFrame:
    """
    Query pre-ingested PostGIS grid_infrastructure table using GiST envelope filter,
    restricting power=line rows to voltage_kv >= 132 while keeping all substations.
    """
    minx = float(cell["minx"]) - pad_deg
    miny = float(cell["miny"]) - pad_deg
    maxx = float(cell["maxx"]) + pad_deg
    maxy = float(cell["maxy"]) + pad_deg

    sql = """
        SELECT osm_id, feature_kind, voltage_kv, ST_AsBinary(geom) AS wkb_geom
        FROM grid_infrastructure
        WHERE (
          feature_kind = 'power=substation'
          OR (feature_kind = 'power=line' AND voltage_kv >= %s)
        )
        AND geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326);
    """
    with conn.cursor() as cur:
        cur.execute(sql, (MIN_HV_VOLTAGE_KV, minx, miny, maxx, maxy))
        rows = cur.fetchall()

    return _rows_to_grid_gdf(rows)


def query_nearest_knn_fallback(conn, cell: dict, limit: int = 25) -> gpd.GeoDataFrame:
    """GiST KNN fallback if no qualifying grid feature exists within +/-10 deg (e.g. far offshore islands)."""
    sql = """
        SELECT osm_id, feature_kind, voltage_kv, ST_AsBinary(geom) AS wkb_geom
        FROM grid_infrastructure
        WHERE (
          feature_kind = 'power=substation'
          OR (feature_kind = 'power=line' AND voltage_kv >= %s)
        )
        ORDER BY geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)
        LIMIT %s;
    """
    with conn.cursor() as cur:
        cur.execute(sql, (MIN_HV_VOLTAGE_KV, float(cell["lon"]), float(cell["lat"]), limit))
        rows = cur.fetchall()

    return _rows_to_grid_gdf(rows)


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
            f"across {len(cells)} cells ({GRID_N}x{GRID_N} grid mean distance, >=132kV HV primary / substation fallback)..."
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
                    "min_grid_km": res["min_dist_km"],
                    "delta_km": delta_km,
                    "selection_mode": res["selection_mode"],
                    "nearest_feature_kind": res["feature_kind"],
                    "nearest_voltage_kv": res["nearest_voltage_kv"],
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
            volt_str = f"{int(round(res['nearest_voltage_kv']))}kV" if res["nearest_voltage_kv"] else "sub "
            print(
                f"  #{cid:2d} {rname[:40]:40s} | prev={prev_str} -> hv_mean={dist_km:5.2f} km "
                f"(min={res['min_dist_km']:5.2f}, {res['selection_mode']:19s}, {volt_str:5s}, "
                f"±{res['search_radius_deg']}°: {res['line_count']:4d}HV/{res['substation_count']:4d}S | city={city_str})"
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
