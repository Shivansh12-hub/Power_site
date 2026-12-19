import json
import time
from pathlib import Path

import requests

from db import get_connection, fetch_grid_cells

GSA_LTA_URL = "https://api.globalsolaratlas.info/data/lta"
REQUEST_DELAY_SEC = 0.35
TIMEOUT_SEC = 20


def fetch_gsa_ghi_daily(lat: float, lon: float) -> float:
    """
    Query Global Solar Atlas Long-Term Average (LTA) API at (lat, lon).
    Returns mean daily GHI in kWh/m2/day (annual GHI kWh/m2 / 365.0).
    Retries once on transient errors.
    """
    params = {"loc": f"{lat:.6f},{lon:.6f}"}
    last_err = None

    for attempt in range(2):
        try:
            resp = requests.get(
                GSA_LTA_URL,
                params=params,
                timeout=TIMEOUT_SEC,
                headers={"User-Agent": "PowerSite-Pipeline/1.0"},
            )
            if resp.status_code in (429, 500, 502, 503, 504) and attempt == 0:
                time.sleep(1.5)
                continue
            resp.raise_for_status()
            payload = resp.json()
            annual_ghi = payload.get("annual", {}).get("data", {}).get("GHI")
            if annual_ghi is None:
                raise ValueError(f"Missing annual.data.GHI in GSA response: {payload}")
            return round(float(annual_ghi) / 365.0, 4)
        except Exception as err:
            last_err = err
            if attempt == 0:
                time.sleep(1.5)

    raise RuntimeError(f"GSA query failed at ({lat}, {lon}): {last_err}")


def main():
    out_dir = Path("/app/data")
    out_dir.mkdir(parents=True, exist_ok=True)

    print("Note: Global Wind Atlas has no equivalent simple point-query JSON API; keeping existing NASA POWER WS50M wind_speed values.")

    conn = get_connection()
    try:
        cells = fetch_grid_cells(conn)
        print(f"Querying Global Solar Atlas LTA API for {len(cells)} grid cells...")

        updates = []
        comparison = []
        failed = []

        for idx, cell in enumerate(cells, start=1):
            cid = cell["cell_id"]
            rname = cell["region_name"]
            lat = float(cell["lat"])
            lon = float(cell["lon"])
            old_solar = cell["solar_irradiance"]
            wind_speed = cell["wind_speed"]

            try:
                new_solar = fetch_gsa_ghi_daily(lat, lon)
                updates.append((new_solar, cid))
                diff = round(new_solar - float(old_solar), 4) if old_solar is not None else None
                comparison.append({
                    "cell_id": cid,
                    "region_name": rname,
                    "nasa_ghi": old_solar,
                    "gsa_ghi": new_solar,
                    "delta_ghi": diff,
                    "wind_speed_nasa": wind_speed,
                })
                print(
                    f"[{idx:2d}/{len(cells)}] #{cid:2d} {rname}: "
                    f"NASA={old_solar} -> GSA={new_solar} kWh/m2/day (delta={diff:+.4f})"
                )
            except Exception as exc:
                failed.append((cid, rname, str(exc)))
                comparison.append({
                    "cell_id": cid,
                    "region_name": rname,
                    "nasa_ghi": old_solar,
                    "gsa_ghi": None,
                    "delta_ghi": None,
                    "wind_speed_nasa": wind_speed,
                    "error": str(exc),
                })
                print(f"[{idx:2d}/{len(cells)}] FAIL #{cid:2d} {rname}: {exc}")

            if idx < len(cells):
                time.sleep(REQUEST_DELAY_SEC)

        if updates:
            with conn.cursor() as cur:
                cur.executemany(
                    """
                    UPDATE cell_parameters
                    SET solar_irradiance = %s,
                        last_updated = NOW()
                    WHERE cell_id = %s;
                    """,
                    updates,
                )
            conn.commit()

        (out_dir / "solar_comparison.json").write_text(
            json.dumps(comparison, indent=2), encoding="utf-8"
        )

        print("\n=== Solar Atlas Update Summary ===")
        print(f"Succeeded: {len(updates)}/{len(cells)} | Failed: {len(failed)}")
        if failed:
            print("Failed cells:", failed)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
