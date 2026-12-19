import csv
import io
import json
import urllib.request
import zipfile
from pathlib import Path

from pyproj import Geod

from db import fetch_grid_cells, get_connection

GEONAMES_CITIES_URL = "https://download.geonames.org/export/dump/cities15000.zip"
CITY_POP_THRESHOLD = 500_000
GEOD = Geod(ellps="WGS84")


def load_indian_major_cities(zip_path: Path) -> list[dict]:
    """Download cities15000.zip if absent and return Indian cities with population >= 500,000."""
    if not zip_path.exists():
        zip_path.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading GeoNames cities15000.zip from {GEONAMES_CITIES_URL}...")
        req = urllib.request.Request(
            GEONAMES_CITIES_URL, headers={"User-Agent": "PowerSite-DataPipeline/1.0"}
        )
        with urllib.request.urlopen(req, timeout=120) as resp:
            zip_path.write_bytes(resp.read())

    cities = []
    excluded_pplx = []
    with zipfile.ZipFile(zip_path, "r") as zf:
        with zf.open("cities15000.txt") as raw:
            reader = csv.reader(io.TextIOWrapper(raw, encoding="utf-8"), delimiter="\t")
            for row in reader:
                if len(row) < 15:
                    continue
                if row[8] != "IN" or row[6] != "P":
                    continue
                pop = int(row[14])
                if pop < CITY_POP_THRESHOLD:
                    continue
                entry = {
                    "geonameid": int(row[0]),
                    "name": row[1],
                    "asciiname": row[2],
                    "lat": float(row[4]),
                    "lon": float(row[5]),
                    "feature_code": row[7],
                    "population": pop,
                }
                # Exclude sub-city sections/neighborhood wards (PPLX, e.g. Dharavi, Rohini, Shivaji Nagar)
                # so distance reflects distinct major cities rather than intra-city quarters.
                if row[7] == "PPLX":
                    excluded_pplx.append(entry)
                else:
                    cities.append(entry)

    cities.sort(key=lambda c: c["population"], reverse=True)
    print(
        f"Loaded {len(cities)} Indian qualifying cities (population >= {CITY_POP_THRESHOLD:,}, "
        f"excluded {len(excluded_pplx)} PPLX neighborhood sections)."
    )
    return cities


def nearest_city(lon: float, lat: float, cities: list[dict]) -> tuple[float, dict]:
    """Compute minimum WGS84 ellipsoidal geodesic distance (km) from cell centroid to qualifying cities."""
    lons = [c["lon"] for c in cities]
    lats = [c["lat"] for c in cities]
    _, _, dists_m = GEOD.inv([lon] * len(cities), [lat] * len(cities), lons, lats)
    best_idx = min(range(len(cities)), key=lambda i: dists_m[i])
    return dists_m[best_idx] / 1000.0, cities[best_idx]


def compute_city_distance_for_point(lon: float, lat: float, cities: list[dict]) -> dict:
    """Return rounded major_city_distance_km and nearest 500k+ city details for a point."""
    dist_km, city = nearest_city(lon, lat, cities)
    return {
        "major_city_distance_km": round(float(dist_km), 2),
        "nearest_city_name": city["asciiname"],
        "nearest_city_feature_code": city["feature_code"],
        "nearest_city_population": city["population"],
    }


def main():
    data_dir = Path("/app/data")
    zip_path = data_dir / "geonames" / "cities15000.zip"
    cities = load_indian_major_cities(zip_path)
    if not cities:
        raise RuntimeError("No Indian 500k+ cities loaded from GeoNames cities15000.zip.")

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        print(f"Computing geodesic distance to nearest 500k+ city for {len(cells)} cells...")

        updates = []
        comparisons = []

        for cell in cells:
            cid = cell["cell_id"]
            rname = cell["region_name"]
            prev_km = cell["major_city_distance_km"]
            city_res = compute_city_distance_for_point(cell["lon"], cell["lat"], cities)
            dist_rounded = city_res["major_city_distance_km"]

            updates.append((dist_rounded, cid))
            diff_km = round(dist_rounded - prev_km, 2) if prev_km is not None else None
            comparisons.append(
                {
                    "cell_id": cid,
                    "region_name": rname,
                    "centroid_lat": round(cell["lat"], 4),
                    "centroid_lon": round(cell["lon"], 4),
                    "previous_estimate_km": prev_km,
                    "geonames_city_distance_km": dist_rounded,
                    "delta_km": diff_km,
                    "nearest_city_name": city_res["nearest_city_name"],
                    "nearest_city_feature_code": city_res["nearest_city_feature_code"],
                    "nearest_city_population": city_res["nearest_city_population"],
                }
            )
            prev_str = f"{prev_km:6.1f}" if prev_km is not None else "  None"
            print(
                f"  #{cid:2d} {rname[:44]:44s} | prev={prev_str} km -> {dist_rounded:6.2f} km "
                f"({city_res['nearest_city_name']}, pop {city_res['nearest_city_population']:,})"
            )

        with conn.cursor() as cur:
            cur.executemany(
                """
                UPDATE cell_parameters
                SET major_city_distance_km = %s,
                    last_updated = NOW()
                WHERE cell_id = %s;
                """,
                updates,
            )
        conn.commit()

        (data_dir / "city_distance_comparison.json").write_text(
            json.dumps(comparisons, indent=2), encoding="utf-8"
        )
        under_30 = [c for c in comparisons if c["geonames_city_distance_km"] < 30.0]
        print(
            f"\nUpdated major_city_distance_km for {len(updates)}/{len(cells)} cells. "
            f"Cells < 30 km (nuclear exclusion threshold): {len(under_30)}"
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
