"""
Download and merge gap-filled CGIAR-CSI SRTM v4.1 (90m / 3 arc-sec) 5x5 deg tiles
covering India (+0.5 deg buffer) into /app/data/srtm/india_srtm_90m.tif.

CGIAR-CSI SRTM90 is derived directly from NASA SRTM with hydrological/peak void
filling across all 32 tiles covering India (757.4 MB zipped -> ~400-500 MB tiled
Int16 DEFLATE GeoTIFF), matching our WorldCover 40m local storage tradeoff (~564 MB)
while sampling center + 4 cardinal 1km slope offsets locally in <5 ms.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
import subprocess
import time
import zipfile
from pathlib import Path

import requests
from shapely.geometry import box

from extract_seismic_zone import ensure_seismic_shapefile, load_seismic_zones

CGIAR_BASE_URL = "https://srtm.csi.cgiar.org/wp-content/uploads/files/srtm_5x5/TIFF"
DATA_DIR = Path("/app/data")
SRTM_DIR = DATA_DIR / "srtm"
RAW_DIR = SRTM_DIR / "tiles_90m"
OUTPUT_TIF = SRTM_DIR / "india_srtm_90m.tif"
TEMP_VRT = SRTM_DIR / "india_srtm_90m.vrt"


def discover_cgiar_tiles(buffer_deg: float = 0.5) -> list[str]:
    zones = load_seismic_zones(
        ensure_seismic_shapefile(DATA_DIR / "seismic" / "Seismic_Zones.shp.zip")
    )
    india_geom = zones.geometry.simplify(0.05).union_all().buffer(buffer_deg)

    candidates = []
    for lat in range(5, 40, 5):
        for lon in range(65, 100, 5):
            if box(lon, lat, lon + 5, lat + 5).intersects(india_geom):
                col = (lon + 180) // 5 + 1
                row = (60 - (lat + 5)) // 5 + 1
                candidates.append(f"srtm_{col:02d}_{row:02d}")
    return sorted(candidates)


def fetch_and_extract_tile(tile_name: str, max_attempts: int = 4) -> Path:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    tif_path = RAW_DIR / f"{tile_name}.tif"
    if tif_path.exists() and tif_path.stat().st_size > 100_000:
        return tif_path

    zip_path = RAW_DIR / f"{tile_name}.zip"
    tmp_zip = RAW_DIR / f"{tile_name}.tmp.zip"
    url = f"{CGIAR_BASE_URL}/{tile_name}.zip"

    last_err = None
    for attempt in range(1, max_attempts + 1):
        try:
            if not zip_path.exists() or zip_path.stat().st_size < 10_000:
                tmp_zip.unlink(missing_ok=True)
                with requests.get(
                    url,
                    headers={"User-Agent": "PowerSite-DataPipeline/1.0"},
                    stream=True,
                    timeout=(15, 120),
                ) as resp:
                    resp.raise_for_status()
                    expected = resp.headers.get("Content-Length")
                    with tmp_zip.open("wb") as f:
                        for chunk in resp.iter_content(chunk_size=262144):
                            if chunk:
                                f.write(chunk)
                    if expected and tmp_zip.stat().st_size != int(expected):
                        raise IOError(
                            f"Short ZIP {tile_name}: got {tmp_zip.stat().st_size}, expected {expected}"
                        )
                tmp_zip.replace(zip_path)

            with zipfile.ZipFile(zip_path, "r") as zf:
                tifs = [n for n in zf.namelist() if n.lower().endswith(".tif")]
                if not tifs:
                    raise RuntimeError(f"No .tif inside {zip_path}")
                tmp_tif = RAW_DIR / f"{tile_name}.tmp.tif"
                with zf.open(tifs[0]) as src_f, tmp_tif.open("wb") as dst_f:
                    while True:
                        buf = src_f.read(1024 * 1024)
                        if not buf:
                            break
                        dst_f.write(buf)
                tmp_tif.replace(tif_path)

            zip_path.unlink(missing_ok=True)
            return tif_path
        except Exception as err:
            last_err = err
            zip_path.unlink(missing_ok=True)
            tmp_zip.unlink(missing_ok=True)
            print(f"  [retry {attempt}/{max_attempts}] {tile_name}: {err}", flush=True)
            if attempt < max_attempts:
                time.sleep(2.0 * attempt)

    raise RuntimeError(f"Failed downloading CGIAR tile {tile_name}: {last_err}")


def main():
    t0 = time.perf_counter()
    SRTM_DIR.mkdir(parents=True, exist_ok=True)

    tiles = discover_cgiar_tiles()
    print(f"Discovered {len(tiles)} CGIAR-CSI SRTM v4.1 (90m) 5x5 tiles covering India...")

    tif_paths = []
    done = 0
    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(fetch_and_extract_tile, t): t for t in tiles}
        for fut in as_completed(futs):
            tname = futs[fut]
            p = fut.result()
            tif_paths.append(p)
            done += 1
            mb = p.stat().st_size / (1024 * 1024)
            print(f"  [{done:2d}/{len(tiles)}] {tname}.tif: {mb:.1f} MB", flush=True)

    list_file = SRTM_DIR / "tiles_90m_list.txt"
    list_file.write_text("\n".join(str(p) for p in sorted(tif_paths)), encoding="utf-8")

    print("Building VRT and merging compressed India SRTM 90m GeoTIFF...", flush=True)
    subprocess.run(
        ["gdalbuildvrt", "-overwrite", "-input_file_list", str(list_file), str(TEMP_VRT)],
        check=True,
    )

    tmp_out = SRTM_DIR / "india_srtm_90m.tmp.tif"
    subprocess.run(
        [
            "gdal_translate",
            "-a_nodata",
            "-32768",
            "-co",
            "COMPRESS=DEFLATE",
            "-co",
            "PREDICTOR=2",
            "-co",
            "TILED=YES",
            "-co",
            "BLOCKXSIZE=512",
            "-co",
            "BLOCKYSIZE=512",
            "-co",
            "BIGTIFF=IF_SAFER",
            str(TEMP_VRT),
            str(tmp_out),
        ],
        check=True,
    )
    tmp_out.replace(OUTPUT_TIF)

    subprocess.run(
        ["gdaladdo", "-q", "-r", "nearest", str(OUTPUT_TIF), "2", "4", "8"],
        check=True,
    )

    # Clean intermediate per-tile uncompressed GeoTIFFs once merged cleanly
    for p in tif_paths:
        p.unlink(missing_ok=True)
    TEMP_VRT.unlink(missing_ok=True)
    list_file.unlink(missing_ok=True)
    try:
        RAW_DIR.rmdir()
    except OSError:
        pass

    final_mb = OUTPUT_TIF.stat().st_size / (1024 * 1024)
    print(f"Built {OUTPUT_TIF} ({final_mb:.1f} MB) in {time.perf_counter() - t0:.1f}s")


if __name__ == "__main__":
    main()
