"""
Resumable parallel HTTP Range downloader for Geofabrik's india-latest.osm.pbf
with chunk verification and official .md5 checksum verification.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import os
import sys
import time
from pathlib import Path

import requests

GEOFABRIK_PBF_URL = "https://download.geofabrik.de/asia/india/india-latest.osm.pbf"
GEOFABRIK_MD5_URL = "https://download.geofabrik.de/asia/india/india-latest.osm.pbf.md5"
OUT_PATH = Path(os.environ.get("INDIA_OSM_PBF_PATH", "/app/data/osm/india-latest.osm.pbf"))
CHUNK_SIZE = 8 * 1024 * 1024  # 8 MiB
WORKERS = 8


def resolve_target():
    head = requests.head(GEOFABRIK_PBF_URL, allow_redirects=True, timeout=20)
    head.raise_for_status()
    url = head.url
    total_size = int(head.headers["Content-Length"])
    md5_resp = requests.get(GEOFABRIK_MD5_URL, timeout=20)
    md5_resp.raise_for_status()
    expected_md5 = md5_resp.text.strip().split()[0].lower()
    return url, total_size, expected_md5


def md5_file(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        while True:
            buf = f.read(4 * 1024 * 1024)
            if not buf:
                break
            h.update(buf)
    return h.hexdigest().lower()


def download_chunk(url: str, chunk_dir: Path, idx: int, start: int, end: int) -> Path:
    expected_len = end - start + 1
    out_file = chunk_dir / f"chunk_{idx:04d}.part"
    if out_file.exists() and out_file.stat().st_size == expected_len:
        return out_file

    tmp_file = chunk_dir / f"chunk_{idx:04d}.tmp"
    for attempt in range(1, 6):
        tmp_file.unlink(missing_ok=True)
        try:
            with requests.get(
                url,
                headers={"Range": f"bytes={start}-{end}", "User-Agent": "PowerSite-Pipeline/1.0"},
                stream=True,
                timeout=(15, 60),
            ) as resp:
                resp.raise_for_status()
                with tmp_file.open("wb") as f:
                    for block in resp.iter_content(chunk_size=262144):
                        if block:
                            f.write(block)
            if tmp_file.stat().st_size != expected_len:
                raise IOError(
                    f"Short chunk {idx}: got {tmp_file.stat().st_size}, expected {expected_len}"
                )
            tmp_file.replace(out_file)
            return out_file
        except Exception as err:
            tmp_file.unlink(missing_ok=True)
            if attempt == 5:
                raise
            time.sleep(min(10.0, 1.5 * attempt))
            print(f"  [chunk {idx} retry {attempt}/5] {err}", flush=True)


def main():
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    chunk_dir = OUT_PATH.parent / "chunks"
    chunk_dir.mkdir(parents=True, exist_ok=True)

    url, total_size, expected_md5 = resolve_target()
    print(f"Target: {url} ({total_size / (1024 * 1024):.1f} MB, md5={expected_md5})", flush=True)

    if OUT_PATH.exists() and OUT_PATH.stat().st_size == total_size:
        print("Full file already exists; verifying MD5...", flush=True)
        got = md5_file(OUT_PATH)
        if got == expected_md5:
            print(f"MD5 verified OK: {got}")
            return
        print(f"MD5 mismatch ({got} != {expected_md5}); re-downloading cleanly...", flush=True)
        OUT_PATH.unlink()

    # Keep safely flushed prefix if partial file exists from earlier curl transfer
    prefix_bytes = 0
    if OUT_PATH.exists():
        raw_sz = OUT_PATH.stat().st_size
        if 0 < raw_sz < total_size:
            prefix_bytes = max(0, (raw_sz - 1024 * 1024) // (1024 * 1024) * (1024 * 1024))
            with OUT_PATH.open("r+b") as f:
                f.truncate(prefix_bytes)
            print(f"Preserved {prefix_bytes / (1024 * 1024):.1f} MB prefix; fetching remainder...", flush=True)
        else:
            OUT_PATH.unlink()

    ranges = []
    pos = prefix_bytes
    idx = 0
    while pos < total_size:
        end = min(total_size - 1, pos + CHUNK_SIZE - 1)
        ranges.append((idx, pos, end))
        pos = end + 1
        idx += 1

    print(f"Downloading {len(ranges)} chunks ({CHUNK_SIZE // (1024 * 1024)} MB each) with {WORKERS} parallel streams...", flush=True)
    t0 = time.perf_counter()
    completed_bytes = 0
    done_chunks = 0

    chunk_files = {}
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = {ex.submit(download_chunk, url, chunk_dir, i, s, e): (i, e - s + 1) for i, s, e in ranges}
        for fut in as_completed(futs):
            i, sz = futs[fut]
            chunk_files[i] = fut.result()
            done_chunks += 1
            completed_bytes += sz
            elapsed = max(time.perf_counter() - t0, 1e-6)
            speed_mbs = (completed_bytes / (1024 * 1024)) / elapsed
            total_done_mb = (prefix_bytes + completed_bytes) / (1024 * 1024)
            pct = 100.0 * (prefix_bytes + completed_bytes) / total_size
            if done_chunks % 5 == 0 or done_chunks == len(ranges):
                print(
                    f"  [{done_chunks:3d}/{len(ranges)}] {pct:5.1f}% ({total_done_mb:6.1f}/{total_size/(1024*1024):.1f} MB) | {speed_mbs:.2f} MB/s",
                    flush=True,
                )

    print("Assembling PBF and verifying MD5...", flush=True)
    mode = "ab" if prefix_bytes > 0 else "wb"
    with OUT_PATH.open(mode) as out_f:
        for i, _, _ in ranges:
            part = chunk_files[i]
            with part.open("rb") as pf:
                while True:
                    buf = pf.read(4 * 1024 * 1024)
                    if not buf:
                        break
                    out_f.write(buf)
            part.unlink()

    try:
        chunk_dir.rmdir()
    except OSError:
        pass

    got_md5 = md5_file(OUT_PATH)
    if got_md5 != expected_md5:
        raise RuntimeError(f"MD5 verification failed: got {got_md5}, expected {expected_md5}")

    print(f"Downloaded & verified {OUT_PATH} ({OUT_PATH.stat().st_size / (1024*1024):.1f} MB, md5={got_md5}) in {time.perf_counter() - t0:.1f}s")


if __name__ == "__main__":
    main()
