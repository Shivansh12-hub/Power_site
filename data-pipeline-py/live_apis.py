import math
import requests

NASA_POWER_URL = "https://power.larc.nasa.gov/api/temporal/climatology/point"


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
