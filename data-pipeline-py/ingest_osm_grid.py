"""
Extract power=line and power=substation features from Geofabrik's local
india-latest.osm.pbf using bounded-memory libosmium passes (<400 MB RAM) and
load them into PostGIS grid_infrastructure with a GiST spatial index.
"""

import os
import re
import sys
import time
from pathlib import Path

import osmium
import psycopg2.extras
from shapely import wkb as shapely_wkb
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import polygonize, unary_union

from db import get_connection

DEFAULT_PBF_PATH = Path(
    os.environ.get("INDIA_OSM_PBF_PATH", "/app/data/osm/india-latest.osm.pbf")
)
BATCH_SIZE = 5000


_THOUSANDS_COMMA_RE = re.compile(r"^\d{1,3}(?:,\d{3})+(?:\.\d+)?(?:\s*(?:k?v|mv))?$", re.IGNORECASE)
_VOLTAGE_TOKEN_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(mv|kv|v)?", re.IGNORECASE)


def parse_voltage_kv(raw_voltage: str | None) -> float | None:
    """
    Parse an OSM 'voltage' tag (normally in volts, optionally multi-valued like
    '132000;220000' or unit-suffixed like '132 kV') into maximum kV, or None.
    """
    if not raw_voltage:
        return None

    values_kv = []
    for chunk in re.split(r"[;/|]+", str(raw_voltage)):
        chunk = chunk.strip()
        if not chunk:
            continue
        sub_parts = [chunk] if _THOUSANDS_COMMA_RE.match(chunk) else re.split(r"[,]+", chunk)
        for part in sub_parts:
            cleaned = part.strip().replace(",", "")
            for num_str, unit in _VOLTAGE_TOKEN_RE.findall(cleaned):
                try:
                    num = float(num_str)
                except ValueError:
                    continue
                if num <= 0:
                    continue
                unit_l = (unit or "").lower()
                if unit_l == "kv":
                    kv = num
                elif unit_l == "mv":
                    kv = num * 1000.0
                else:
                    kv = num / 1000.0
                values_kv.append(kv)

    return round(max(values_kv), 3) if values_kv else None


class BatchPostGISWriter:
    def __init__(self, conn, batch_size: int = BATCH_SIZE):
        self.conn = conn
        self.batch_size = batch_size
        self.buffer = []
        self.inserted_total = 0

    def add(self, osm_id: str, feature_kind: str, geom, voltage_kv: float | None = None):
        if geom is None or geom.is_empty:
            return
        wkb_bytes = shapely_wkb.dumps(geom)
        self.buffer.append((osm_id, feature_kind, voltage_kv, psycopg2.Binary(wkb_bytes)))
        if len(self.buffer) >= self.batch_size:
            self.flush()

    def flush(self):
        if not self.buffer:
            return
        deduped = {}
        for osm_id, feature_kind, voltage_kv, wkb_bin in self.buffer:
            deduped[(osm_id, feature_kind)] = (osm_id, feature_kind, voltage_kv, wkb_bin)
        rows = list(deduped.values())

        sql = """
            INSERT INTO grid_infrastructure (osm_id, feature_kind, voltage_kv, geom)
            VALUES %s
            ON CONFLICT (osm_id, feature_kind) DO UPDATE
            SET voltage_kv = EXCLUDED.voltage_kv,
                geom = EXCLUDED.geom;
        """
        with self.conn.cursor() as cur:
            psycopg2.extras.execute_values(
                cur,
                sql,
                rows,
                template="(%s, %s, %s, ST_SetSRID(ST_GeomFromWKB(%s), 4326))",
                page_size=min(2000, self.batch_size),
            )
        self.conn.commit()
        self.inserted_total += len(rows)
        self.buffer.clear()


class Pass0SubstationRelations(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.relations = []
        self.member_way_ids = set()

    def relation(self, r):
        if r.tags.get("power") == "substation":
            outer_ways = [m.ref for m in r.members if m.type == "w" and m.role in ("outer", "")]
            if not outer_ways:
                outer_ways = [m.ref for m in r.members if m.type == "w"]
            if outer_ways:
                self.relations.append((r.id, outer_ways))
                self.member_way_ids.update(outer_ways)


class Pass1WaysAndSubNodes(osmium.SimpleHandler):
    def __init__(self, rel_way_ids: set[int]):
        super().__init__()
        self.rel_way_ids = rel_way_ids
        self.line_ways = []       # (way_id, [node_ids], voltage_kv)
        self.sub_ways = []        # (way_id, [node_ids])
        self.rel_way_refs = {}    # way_id -> [node_ids]
        self.sub_nodes = []       # (node_id, lon, lat)
        self.needed_node_ids = set()
        self.line_voltage_tagged = 0
        self.line_voltage_untagged = 0
        self.unparseable_voltage_samples = []

    def node(self, n):
        if n.tags.get("power") == "substation" and n.location.valid():
            self.sub_nodes.append((n.id, n.location.lon, n.location.lat))

    def way(self, w):
        power = w.tags.get("power")
        need_rel = w.id in self.rel_way_ids
        if power not in ("line", "substation") and not need_rel:
            return

        refs = [n.ref for n in w.nodes]
        if len(refs) < 2:
            return

        self.needed_node_ids.update(refs)
        if power == "line":
            raw_v = w.tags.get("voltage")
            voltage_kv = parse_voltage_kv(raw_v)
            if voltage_kv is not None:
                self.line_voltage_tagged += 1
            else:
                self.line_voltage_untagged += 1
                if raw_v and len(self.unparseable_voltage_samples) < 20:
                    self.unparseable_voltage_samples.append(raw_v)
            self.line_ways.append((w.id, refs, voltage_kv))
        elif power == "substation":
            self.sub_ways.append((w.id, refs))
        if need_rel:
            self.rel_way_refs[w.id] = refs


class Pass2NeededCoords(osmium.SimpleHandler):
    def __init__(self, needed_node_ids: set[int]):
        super().__init__()
        self.needed = needed_node_ids
        self.coords = {}

    def node(self, n):
        if n.id in self.needed and n.location.valid():
            self.coords[n.id] = (n.location.lon, n.location.lat)


def main():
    pbf_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PBF_PATH
    if not pbf_path.exists():
        raise FileNotFoundError(f"OSM PBF file not found at {pbf_path}")

    pbf_mb = pbf_path.stat().st_size / (1024 * 1024)
    print(f"Ingesting power=line and power=substation from {pbf_path} ({pbf_mb:.1f} MB)...", flush=True)
    t0 = time.perf_counter()

    # Pass 0: relations only (~1-2s)
    p0 = Pass0SubstationRelations()
    p0.apply_file(str(pbf_path), locations=False)
    print(
        f"  Pass 0 (relations): {len(p0.relations):,} substation relations referencing {len(p0.member_way_ids):,} ways ({time.perf_counter() - t0:.1f}s)",
        flush=True,
    )

    # Pass 1: tagged substation nodes + power ways (zero node coordinate cache)
    t1 = time.perf_counter()
    p1 = Pass1WaysAndSubNodes(p0.member_way_ids)
    p1.apply_file(str(pbf_path), locations=False)
    print(
        f"  Pass 1 (tags): lines={len(p1.line_ways):,} "
        f"(voltage_kv parsed={p1.line_voltage_tagged:,}, untagged/unparseable={p1.line_voltage_untagged:,}), "
        f"sub_ways={len(p1.sub_ways):,}, "
        f"sub_nodes={len(p1.sub_nodes):,}, needed_nodes={len(p1.needed_node_ids):,} ({time.perf_counter() - t1:.1f}s)",
        flush=True,
    )
    if p1.unparseable_voltage_samples:
        print(f"  Unparseable/zero raw voltage tag samples: {p1.unparseable_voltage_samples}", flush=True)

    # Pass 2: collect coordinates ONLY for nodes belonging to power features
    t2 = time.perf_counter()
    p2 = Pass2NeededCoords(p1.needed_node_ids)
    p2.apply_file(str(pbf_path), locations=False)
    coords = p2.coords
    print(
        f"  Pass 2 (coords): resolved {len(coords):,}/{len(p1.needed_node_ids):,} node coordinates ({time.perf_counter() - t2:.1f}s)",
        flush=True,
    )

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS grid_infrastructure (
                  id SERIAL PRIMARY KEY,
                  osm_id TEXT NOT NULL,
                  feature_kind TEXT NOT NULL CHECK (feature_kind IN ('power=line', 'power=substation')),
                  voltage_kv DOUBLE PRECISION,
                  geom GEOMETRY(Geometry, 4326) NOT NULL,
                  CONSTRAINT uq_grid_infrastructure_osm_kind UNIQUE (osm_id, feature_kind)
                );
                ALTER TABLE grid_infrastructure
                  ADD COLUMN IF NOT EXISTS voltage_kv DOUBLE PRECISION;
                CREATE INDEX IF NOT EXISTS idx_grid_infrastructure_geom
                  ON grid_infrastructure USING GIST (geom);
                CREATE INDEX IF NOT EXISTS idx_grid_infrastructure_kind_voltage
                  ON grid_infrastructure (feature_kind, voltage_kv);
                TRUNCATE TABLE grid_infrastructure RESTART IDENTITY;
                """
            )
        conn.commit()

        writer = BatchPostGISWriter(conn)
        skipped = 0

        # 1. Substation point nodes
        for nid, lon, lat in p1.sub_nodes:
            writer.add(f"node/{nid}", "power=substation", Point(lon, lat))

        # 2. Power lines (with parsed max voltage_kv when present)
        for wid, refs, voltage_kv in p1.line_ways:
            pts = [coords[r] for r in refs if r in coords]
            if len(pts) >= 2:
                writer.add(f"way/{wid}", "power=line", LineString(pts), voltage_kv=voltage_kv)
            else:
                skipped += 1

        # 3. Substation ways (Polygon if closed >=4 pts, else centroid Point)
        for wid, refs in p1.sub_ways:
            pts = [coords[r] for r in refs if r in coords]
            if not pts:
                skipped += 1
                continue
            if refs[0] == refs[-1] and len(pts) >= 4:
                poly = Polygon(pts)
                geom = poly if poly.is_valid and not poly.is_empty else poly.buffer(0)
                if geom.is_empty:
                    geom = Point(pts[0])
            else:
                avg_x = sum(p[0] for p in pts) / len(pts)
                avg_y = sum(p[1] for p in pts) / len(pts)
                geom = Point(avg_x, avg_y)
            writer.add(f"way/{wid}", "power=substation", geom)

        # 4. Substation relations
        for rid, outer_wids in p0.relations:
            lines = []
            for wid in outer_wids:
                refs = p1.rel_way_refs.get(wid) or []
                pts = [coords[r] for r in refs if r in coords]
                if len(pts) >= 2:
                    lines.append(LineString(pts))
            if not lines:
                skipped += 1
                continue
            polys = list(polygonize(lines))
            if len(polys) == 1:
                geom = polys[0]
            elif len(polys) > 1:
                geom = MultiPolygon(polys)
            else:
                geom = unary_union(lines).centroid
            writer.add(f"relation/{rid}", "power=substation", geom)

        writer.flush()

        with conn.cursor() as cur:
            cur.execute("ANALYZE grid_infrastructure;")
            cur.execute(
                """
                SELECT
                  feature_kind,
                  COUNT(*) AS total,
                  COUNT(voltage_kv) AS with_voltage_kv,
                  COUNT(*) FILTER (WHERE voltage_kv >= 132) AS hv_132_plus
                FROM grid_infrastructure
                GROUP BY feature_kind
                ORDER BY feature_kind;
                """
            )
            summary = cur.fetchall()
            cur.execute(
                """
                SELECT voltage_kv, COUNT(*)
                FROM grid_infrastructure
                WHERE feature_kind = 'power=line'
                GROUP BY voltage_kv
                ORDER BY COUNT(*) DESC
                LIMIT 15;
                """
            )
            top_voltages = cur.fetchall()
        conn.commit()

        dt = time.perf_counter() - t0
        print(
            f"\nIngested {writer.inserted_total:,} features (skipped={skipped}) in {dt:.1f}s\n"
            f"  summary={summary}\n"
            f"  top_line_voltages_kv={top_voltages}",
            flush=True,
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
