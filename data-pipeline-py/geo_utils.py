import math
import numpy as np
import shapely
from pyproj import CRS, Geod, Transformer
from shapely import STRtree
from shapely.geometry import Point
from shapely.ops import nearest_points

_GEOD = Geod(ellps="WGS84")
DEFAULT_GRID_N = 7


def build_box_bounds(
    center_lat: float,
    center_lon: float,
    width_km: float = 50.0,
    region_name: str = "Live Query",
) -> dict:
    """
    Build a ~width_km x width_km bounding dict around (center_lat, center_lon) in SRID 4326,
    using the exact cos(lat) meridian scaling from backend/db/seed.js & generate-grid-points.js.
    """
    half_km = float(width_km) / 2.0
    half_lat_deg = half_km / 111.32
    cos_lat = max(math.cos(math.radians(center_lat)), 1e-6)
    km_per_lon_deg = 111.32 * cos_lat
    half_lon_deg = half_km / km_per_lon_deg

    return {
        "cell_id": 0,
        "region_name": region_name,
        "lat": round(float(center_lat), 6),
        "lon": round(float(center_lon), 6),
        "miny": round(center_lat - half_lat_deg, 6),
        "maxy": round(center_lat + half_lat_deg, 6),
        "minx": round(center_lon - half_lon_deg, 6),
        "maxx": round(center_lon + half_lon_deg, 6),
    }


def build_50km_cell_bounds(center_lat: float, center_lon: float, region_name: str = "Live Query") -> dict:
    """Build a ~50km x 50km cell box around (center_lat, center_lon) matching grid_cells geometry."""
    return build_box_bounds(center_lat, center_lon, width_km=50.0, region_name=region_name)


def build_10km_cell_bounds(center_lat: float, center_lon: float, region_name: str = "Local 10km") -> dict:
    """Build a ~10km x 10km box around (center_lat, center_lon) for localized population checks."""
    return build_box_bounds(center_lat, center_lon, width_km=10.0, region_name=region_name)


def build_cell_sample_points(cell: dict, grid_n: int = DEFAULT_GRID_N) -> list:
    """
    Generate grid_n x grid_n evenly-spaced interior (lon, lat) points across
    a grid cell's ~50km polygon bounding box (minx..maxx, miny..maxy).
    """
    minx, maxx = float(cell["minx"]), float(cell["maxx"])
    miny, maxy = float(cell["miny"]), float(cell["maxy"])
    pts = []
    for i in range(grid_n):
        x = minx + ((i + 0.5) / grid_n) * (maxx - minx)
        for j in range(grid_n):
            y = miny + ((j + 0.5) / grid_n) * (maxy - miny)
            pts.append((x, y))
    return pts


def geodesic_nearest(lon: float, lat: float, gdf):
    """
    Compute exact WGS84 ellipsoidal geodesic distance (km) from (lon, lat)
    to the nearest geometry feature in a GeoDataFrame (EPSG:4326) via local centered AEQD.
    Returns (distance_km, nearest_row) or (None, None) if gdf is empty.
    """
    if gdf.empty:
        return None, None

    aeqd = CRS.from_proj4(
        f"+proj=aeqd +lat_0={lat:.8f} +lon_0={lon:.8f} +datum=WGS84 +units=km +no_defs"
    )
    to_4326 = Transformer.from_crs(aeqd, "EPSG:4326", always_xy=True)

    proj_gdf = gdf.to_crs(aeqd)
    origin = Point(0.0, 0.0)
    dists = proj_gdf.geometry.distance(origin)
    nearest_idx = dists.idxmin()
    nearest_row = proj_gdf.loc[nearest_idx]

    _, nearest_pt = nearest_points(origin, nearest_row.geometry)
    lon_b, lat_b = to_4326.transform(nearest_pt.x, nearest_pt.y)
    _, _, dist_m = _GEOD.inv(lon, lat, lon_b, lat_b)
    return round(dist_m / 1000.0, 2), gdf.loc[nearest_idx]


def _project_grid_distances_aeqd(cell: dict, sample_pts: list, gdf, pad_deg: float = 1.0):
    """
    Shared AEQD projection and STRtree nearest-geometry lookup for grid sample points.
    Returns (sub, idx_arr, geom_arr, proj_pts, nearest_pos, planar_dists_km, to_4326)
    or None if gdf is empty.
    """
    if gdf.empty:
        return None

    # Narrow to nearby features around the cell first (expand or fallback if empty, e.g. deserts/islands)
    minx = float(cell["minx"]) - pad_deg
    miny = float(cell["miny"]) - pad_deg
    maxx = float(cell["maxx"]) + pad_deg
    maxy = float(cell["maxy"]) + pad_deg
    sub = gdf.cx[minx:maxx, miny:maxy]
    if sub.empty:
        sub = gdf

    center_lon = float(cell["lon"])
    center_lat = float(cell["lat"])
    aeqd = CRS.from_proj4(
        f"+proj=aeqd +lat_0={center_lat:.8f} +lon_0={center_lon:.8f} +datum=WGS84 +units=km +no_defs"
    )
    to_aeqd = Transformer.from_crs("EPSG:4326", aeqd, always_xy=True)
    to_4326 = Transformer.from_crs(aeqd, "EPSG:4326", always_xy=True)

    proj_pts = np.array([Point(*to_aeqd.transform(px, py)) for px, py in sample_pts], dtype=object)
    proj_sub = sub.to_crs(aeqd)
    geom_arr = proj_sub.geometry.to_numpy()
    idx_arr = proj_sub.index.to_numpy()

    tree = STRtree(geom_arr)
    nearest_pos = tree.nearest(proj_pts)
    planar_dists_km = shapely.distance(proj_pts, geom_arr[nearest_pos])
    return sub, idx_arr, geom_arr, proj_pts, nearest_pos, planar_dists_km, to_4326


def geodesic_min_grid_distance(cell: dict, sample_pts: list, gdf, pad_deg: float = 1.0):
    """
    Compute the minimum WGS84 ellipsoidal geodesic distance (km) from any of sample_pts
    in cell to any feature in gdf (EPSG:4326).
    Returns (min_distance_km, nearest_row, best_sample_lon_lat).
    """
    ctx = _project_grid_distances_aeqd(cell, sample_pts, gdf, pad_deg=pad_deg)
    if ctx is None:
        return None, None, None
    _, idx_arr, geom_arr, proj_pts, nearest_pos, planar_dists_km, to_4326 = ctx

    best_pt_pos = int(np.argmin(planar_dists_km))
    best_geom_pos = int(nearest_pos[best_pt_pos])
    best_df_idx = idx_arr[best_geom_pos]

    p_best_aeqd = proj_pts[best_pt_pos]
    g_best_aeqd = geom_arr[best_geom_pos]
    _, near_on_geom = nearest_points(p_best_aeqd, g_best_aeqd)

    lon_a, lat_a = sample_pts[best_pt_pos]
    lon_b, lat_b = to_4326.transform(near_on_geom.x, near_on_geom.y)
    _, _, dist_m = _GEOD.inv(lon_a, lat_a, lon_b, lat_b)

    return round(dist_m / 1000.0, 2), gdf.loc[best_df_idx], (lon_a, lat_a)


def geodesic_mean_grid_distance(cell: dict, sample_pts: list, gdf, pad_deg: float = 1.0):
    """
    Compute mean and minimum WGS84 ellipsoidal geodesic distances (km) across all
    sample_pts in cell to nearest qualifying features in gdf (EPSG:4326).
    Returns (mean_distance_km, min_distance_km, nearest_row, best_sample_lon_lat).
    """
    ctx = _project_grid_distances_aeqd(cell, sample_pts, gdf, pad_deg=pad_deg)
    if ctx is None:
        return None, None, None, None
    _, idx_arr, geom_arr, proj_pts, nearest_pos, _, to_4326 = ctx

    geod_dists_km = []
    for pt_pos, geom_pos in enumerate(nearest_pos):
        p_aeqd = proj_pts[pt_pos]
        g_aeqd = geom_arr[int(geom_pos)]
        _, near_on_geom = nearest_points(p_aeqd, g_aeqd)
        lon_a, lat_a = sample_pts[pt_pos]
        lon_b, lat_b = to_4326.transform(near_on_geom.x, near_on_geom.y)
        _, _, dist_m = _GEOD.inv(lon_a, lat_a, lon_b, lat_b)
        geod_dists_km.append(dist_m / 1000.0)

    best_pt_pos = int(np.argmin(geod_dists_km))
    best_df_idx = idx_arr[int(nearest_pos[best_pt_pos])]
    mean_km = round(float(np.mean(geod_dists_km)), 2)
    min_km = round(float(geod_dists_km[best_pt_pos]), 2)
    return mean_km, min_km, gdf.loc[best_df_idx], sample_pts[best_pt_pos]
