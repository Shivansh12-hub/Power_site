import math
import requests

NASA_POWER_URL = "https://power.larc.nasa.gov/api/temporal/climatology/point"
OPENTOPODATA_URL = "https://api.opentopodata.org/v1/srtm30m"
OFFSET_KM = 1.0


def fetch_nasa_power_point(lat: float, lon: float, timeout_sec: float = 12.0) -> dict:
    """
    Query NASA POWER climatology API at (lat, lon) matching data-pipeline/fetch-nasa-power.js:
    extracts WS50M (50 m wind speed, m/s) and ALLSKY_SFC_SW_DWN (fallback irradiance).
    """
    params = {
        "parameters": "ALLSKY_SFC_SW_DWN,WS50M",
        "community": "RE",
        "longitude": f"{lon:.6f}",
        "latitude": f"{lat:.6f}",
        "format": "JSON",
    }
    last_err = None
    for attempt in range(2):
        try:
            resp = requests.get(
                NASA_POWER_URL,
                params=params,
                timeout=timeout_sec,
                headers={"User-Agent": "PowerSite-LiveService/1.0"},
            )
            resp.raise_for_status()
            payload = resp.json()
            param_block = payload.get("properties", {}).get("parameter", {})
            wind = param_block.get("WS50M", {}).get("ANN")
            solar = param_block.get("ALLSKY_SFC_SW_DWN", {}).get("ANN")

            def _valid(val):
                return isinstance(val, (int, float)) and math.isfinite(val) and val > -900

            if not _valid(wind):
                raise ValueError(f"Invalid NASA POWER WS50M={wind}")

            return {
                "wind_speed": round(float(wind), 2),
                "solar_irradiance_nasa": round(float(solar), 2) if _valid(solar) else None,
            }
        except Exception as err:
            last_err = err

    raise RuntimeError(f"NASA POWER query failed at ({lat}, {lon}): {last_err}")


def fetch_elevation_and_slope(lat: float, lon: float, timeout_sec: float = 10.0) -> dict:
    """
    Query OpenTopoData SRTM30m at centroid + 4 cardinal 1 km offsets matching
    data-pipeline/fetch-elevation.js, returning elevation (m) and max slope (degrees).
    """
    delta_lat = OFFSET_KM / 111.32
    cos_lat = max(math.cos(math.radians(lat)), 1e-6)
    delta_lon = OFFSET_KM / (111.32 * cos_lat)

    points = [
        (lat, lon),
        (round(lat + delta_lat, 6), lon),
        (round(lat - delta_lat, 6), lon),
        (lat, round(lon + delta_lon, 6)),
        (lat, round(lon - delta_lon, 6)),
    ]
    locations = "|".join(f"{p_lat},{p_lon}" for p_lat, p_lon in points)

    last_err = None
    for attempt in range(2):
        try:
            resp = requests.get(
                OPENTOPODATA_URL,
                params={"locations": locations},
                timeout=timeout_sec,
                headers={"User-Agent": "PowerSite-LiveService/1.0"},
            )
            resp.raise_for_status()
            data = resp.json()
            results = data.get("results")
            if data.get("status") != "OK" or not isinstance(results, list) or len(results) != 5:
                raise ValueError(f"Unexpected OpenTopoData response: {str(data)[:200]}")

            center_elev = results[0].get("elevation")
            if not isinstance(center_elev, (int, float)) or not math.isfinite(center_elev):
                raise ValueError(f"Center elevation missing/ocean at ({lat}, {lon})")

            slopes_deg = []
            for item in results[1:]:
                nbr = item.get("elevation")
                if isinstance(nbr, (int, float)) and math.isfinite(nbr):
                    rise_m = abs(float(nbr) - float(center_elev))
                    slope_deg = math.degrees(math.atan(rise_m / (OFFSET_KM * 1000.0)))
                    slopes_deg.append(slope_deg)

            if not slopes_deg:
                raise ValueError(f"All 4 cardinal neighbor elevations null around ({lat}, {lon})")

            return {
                "elevation": round(float(center_elev), 2),
                "slope": round(max(slopes_deg), 2),
                "valid_neighbors": len(slopes_deg),
            }
        except Exception as err:
            last_err = err

    raise RuntimeError(f"OpenTopoData SRTM30m failed at ({lat}, {lon}): {last_err}")
