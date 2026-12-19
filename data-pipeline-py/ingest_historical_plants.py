"""
Populate PowerSite's historical_plants table from the WRI Global Power Plant Database
filtered to Indian plants (country == 'IND') matching PowerSite's 4 modeled types:
solar, wind, hydro, nuclear.
"""

import collections
import csv
import os
import urllib.request
from pathlib import Path

import psycopg2.extras

from db import get_connection

WRI_CSV_URL = (
    "https://raw.githubusercontent.com/wri/global-power-plant-database/master/"
    "output_database/global_power_plant_database.csv"
)
DEFAULT_WRI_CSV_PATH = Path(
    os.environ.get("WRI_GPPD_CSV_PATH", "/app/data/wri/global_power_plant_database.csv")
)

FUEL_TO_PLANT_TYPE = {
    "Solar": "solar",
    "Wind": "wind",
    "Hydro": "hydro",
    "Nuclear": "nuclear",
}


def ensure_wri_csv(csv_path: Path = DEFAULT_WRI_CSV_PATH) -> Path:
    if csv_path.exists() and csv_path.stat().st_size > 1_000_000:
        return csv_path
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading WRI Global Power Plant Database CSV -> {csv_path}...", flush=True)
    urllib.request.urlretrieve(WRI_CSV_URL, csv_path)
    return csv_path


def parse_commissioning_year(raw_year: str | None) -> int | None:
    text = (raw_year or "").strip()
    if not text:
        return None
    try:
        year = int(round(float(text)))
    except ValueError:
        return None
    return year if 1850 <= year <= 2100 else None


def load_indian_plants(csv_path: Path) -> tuple[list[tuple], dict]:
    records = []
    included_counts = collections.Counter()
    skipped_counts = collections.Counter()
    total_ind = 0

    with csv_path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            if (row.get("country") or "").strip().upper() != "IND":
                continue
            total_ind += 1
            fuel = (row.get("primary_fuel") or "").strip()
            plant_type = FUEL_TO_PLANT_TYPE.get(fuel)
            if not plant_type:
                skipped_counts[fuel or "Unknown"] += 1
                continue

            lat = float(row["latitude"])
            lon = float(row["longitude"])
            capacity_mw = float(row["capacity_mw"])
            name = (row.get("name") or "").strip()
            year = parse_commissioning_year(row.get("commissioning_year"))
            upstream_src = (row.get("source") or "").strip()
            source = f"WRI GPPD ({upstream_src})" if upstream_src else "WRI GPPD"

            records.append((name, plant_type, lat, lon, capacity_mw, year, source))
            included_counts[plant_type] += 1

    stats = {
        "total_ind_rows": total_ind,
        "included_total": len(records),
        "included_by_type": dict(included_counts),
        "skipped_total": sum(skipped_counts.values()),
        "skipped_by_fuel": dict(skipped_counts),
        "with_commissioning_year": sum(1 for r in records if r[5] is not None),
    }
    return records, stats


def main():
    csv_path = ensure_wri_csv()
    records, stats = load_indian_plants(csv_path)

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE TABLE historical_plants RESTART IDENTITY;")
            psycopg2.extras.execute_values(
                cur,
                """
                INSERT INTO historical_plants (
                  name,
                  plant_type,
                  lat,
                  lon,
                  capacity_mw,
                  commissioning_year,
                  source
                )
                VALUES %s;
                """,
                records,
                page_size=500,
            )
            cur.execute(
                """
                SELECT plant_type, COUNT(*) AS cnt,
                       ROUND(SUM(capacity_mw)::numeric, 1) AS total_mw,
                       COUNT(commissioning_year) AS with_year
                FROM historical_plants
                GROUP BY plant_type
                ORDER BY cnt DESC;
                """
            )
            db_summary = cur.fetchall()
        conn.commit()
    finally:
        conn.close()

    print(
        f"Populated historical_plants from WRI GPPD (IND total={stats['total_ind_rows']:,}):\n"
        f"  Inserted: {stats['included_total']:,} ({stats['included_by_type']}), with_year={stats['with_commissioning_year']}\n"
        f"  Skipped non-modeled fuels: {stats['skipped_total']:,} ({stats['skipped_by_fuel']})\n"
        f"  DB verification: {db_summary}",
        flush=True,
    )


if __name__ == "__main__":
    main()
