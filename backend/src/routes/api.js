const express = require('express');
const { pool } = require('../db');
const persistCellScores = require('../scoring/persist');
const { scoreAll } = require('../scoring');

const VALID_PLANT_TYPES = ['solar', 'wind', 'hydro', 'nuclear'];
const HISTORICAL_SORT_COLUMNS = {
  capacity_mw: 'capacity_mw',
  commissioning_year: 'commissioning_year',
  name: 'name',
};
const PYTHON_SERVICE_URL = (process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const PYTHON_TIMEOUT_MS = Number(process.env.PYTHON_SERVICE_TIMEOUT_MS || 45000);
const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';
const NOMINATIM_USER_AGENT =
  process.env.NOMINATIM_USER_AGENT ||
  'PowerSite/1.0 (Indian subcontinent power plant siting advisor; educational project)';
const NOMINATIM_MIN_INTERVAL_MS = 1100;
const NOMINATIM_TIMEOUT_MS = Number(process.env.NOMINATIM_TIMEOUT_MS || 10000);

const router = express.Router();

let nominatimQueueTail = Promise.resolve();
let lastNominatimCallAt = 0;

/**
 * Serialize and pace outbound OpenStreetMap Nominatim requests at <= ~0.9 req/s
 * with a genuine HTTP User-Agent header (browsers strip custom User-Agent in Fetch).
 */
function enqueueNominatimRequest(taskFn) {
  const scheduled = nominatimQueueTail.then(async () => {
    const elapsed = Date.now() - lastNominatimCallAt;
    if (elapsed < NOMINATIM_MIN_INTERVAL_MS) {
      await new Promise((resolve) => setTimeout(resolve, NOMINATIM_MIN_INTERVAL_MS - elapsed));
    }
    lastNominatimCallAt = Date.now();
    return taskFn();
  });
  nominatimQueueTail = scheduled.catch(() => {});
  return scheduled;
}

function parsePlantType(raw) {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_PLANT_TYPES.includes(val) ? val : null;
}

router.post('/score-point', async (req, res) => {
  const reqStartMs = performance.now();
  const lat = Number(req.body?.lat);
  const lon = Number(req.body?.lon);

  if (
    req.body?.lat === undefined ||
    req.body?.lon === undefined ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res.status(400).json({
      error: 'Invalid or missing lat/lon in JSON body; expected lat in [-90, 90] and lon in [-180, 180]',
    });
  }

  let pyPayload;
  try {
    const pyResp = await fetch(`${PYTHON_SERVICE_URL}/score-point`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lon }),
      signal: AbortSignal.timeout(PYTHON_TIMEOUT_MS),
    });

    if (!pyResp.ok) {
      const errText = await pyResp.text();
      return res.status(502).json({
        error: `Python scoring service returned HTTP ${pyResp.status}`,
        detail: errText.slice(0, 500),
      });
    }

    pyPayload = await pyResp.json();
  } catch (err) {
    console.error('Failed to call Python scoring-service:', err.message);
    return res.status(503).json({
      error: 'Python spatial parameter service is unreachable or timed out',
      detail: err.message,
    });
  }

  const parameters = pyPayload.parameters || {};
  const provenance = pyPayload.provenance || {};
  const unavailableParameters = Object.entries(provenance)
    .filter(([, source]) => source === 'unavailable')
    .map(([key]) => key);

  const scores = scoreAll(parameters);
  const rankedScores = VALID_PLANT_TYPES
    .map((plantType) => ({
      plant_type: plantType,
      ...scores[plantType],
    }))
    .sort((a, b) => {
      if (a.excluded !== b.excluded) return a.excluded ? 1 : -1;
      return b.score - a.score;
    });

  const totalMs = Math.round((performance.now() - reqStartMs) * 10) / 10;
  const pythonMs = pyPayload.metadata?.total_ms ?? totalMs;
  const nodeOverheadMs = Math.max(0, Math.round((totalMs - pythonMs) * 10) / 10);

  return res.json({
    lat: pyPayload.lat ?? lat,
    lon: pyPayload.lon ?? lon,
    cell_bounds: pyPayload.cell_bounds || null,
    parameters,
    provenance,
    unavailable_parameters: unavailableParameters,
    missing_parameter_policy: 'conservative_zero',
    scores,
    ranked_scores: rankedScores,
    timing: {
      total_ms: totalMs,
      python_service_ms: pythonMs,
      node_overhead_ms: nodeOverheadMs,
      step_ms: pyPayload.metadata?.step_ms || {},
      performance_note:
        unavailableParameters.length > 0
          ? `Computed in ${totalMs} ms; unavailable parameter(s) [${unavailableParameters.join(', ')}] treated as 0-point contribution.`
          : `Computed all 12 parameters live in ${totalMs} ms.`,
    },
    details: {
      grid_sampling: pyPayload.metadata?.grid_sampling || null,
      diagnostics: pyPayload.metadata?.diagnostics || {},
      errors: pyPayload.metadata?.errors || {},
    },
  });
});

router.post('/score-all-cells', async (_req, res) => {
  try {
    const { rows: cells } = await pool.query('SELECT id FROM grid_cells ORDER BY id');

    let cellsScored = 0;
    const errors = [];

    for (const cell of cells) {
      try {
        await persistCellScores(cell.id);
        cellsScored += 1;
      } catch (err) {
        errors.push({
          cell_id: cell.id,
          error: err.message,
        });
      }
    }

    return res.json({
      cells_scored: cellsScored,
      errors,
    });
  } catch (err) {
    console.error('Failed to score all cells:', err.message);
    return res.status(500).json({
      error: 'Failed to score cells',
      detail: err.message,
    });
  }
});

router.get('/cells', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        id,
        region_name,
        ST_Y(centroid) AS lat,
        ST_X(centroid) AS lon
      FROM grid_cells
      ORDER BY id
    `);

    return res.json({
      cells: rows,
    });
  } catch (err) {
    console.error('Failed to fetch cells:', err.message);
    return res.status(500).json({
      error: 'Failed to fetch cells',
      detail: err.message,
    });
  }
});

router.get('/cells/scores-by-type', async (req, res) => {
  const plantType = parsePlantType(req.query.plant_type);
  if (!plantType) {
    return res.status(400).json({
      error: `Invalid or missing plant_type. Expected one of: ${VALID_PLANT_TYPES.join(', ')}`,
    });
  }

  try {
    const { rows } = await pool.query(
      `SELECT
        gc.id AS cell_id,
        gc.region_name,
        ST_Y(gc.centroid) AS lat,
        ST_X(gc.centroid) AS lon,
        ps.plant_type,
        ps.score,
        ps.excluded,
        ps.exclusion_reason,
        ps.computed_at
      FROM grid_cells gc
      LEFT JOIN plant_scores ps
        ON ps.cell_id = gc.id
        AND ps.plant_type = $1
      ORDER BY gc.id ASC`,
      [plantType]
    );

    return res.json({
      plant_type: plantType,
      cells: rows,
    });
  } catch (err) {
    console.error('Failed to fetch scores by plant type:', err.message);
    return res.status(500).json({
      error: 'Failed to fetch cell scores by type',
      detail: err.message,
    });
  }
});

router.get('/cells/locate', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);

  if (
    req.query.lat === undefined ||
    req.query.lon === undefined ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res.status(400).json({
      error: 'Invalid or missing lat/lon query parameters; expected lat in [-90, 90] and lon in [-180, 180]',
    });
  }

  try {
    const { rows } = await pool.query(
      `SELECT
        gc.id,
        gc.region_name,
        ST_Y(gc.centroid) AS centroid_lat,
        ST_X(gc.centroid) AS centroid_lon,
        cp.solar_irradiance,
        cp.wind_speed,
        cp.elevation,
        cp.slope,
        cp.water_distance_km,
        cp.water_type,
        cp.population_density,
        cp.population_density_local_10km,
        cp.major_city_distance_km,
        cp.seismic_zone,
        cp.land_cover_type,
        cp.grid_infra_distance_km,
        cp.border_distance_km,
        cp.last_updated
      FROM grid_cells gc
      LEFT JOIN cell_parameters cp ON cp.cell_id = gc.id
      WHERE ST_Contains(gc.geom, ST_SetSRID(ST_MakePoint($1, $2), 4326))
      ORDER BY cp.last_updated DESC NULLS LAST, cp.id DESC NULLS LAST, gc.id ASC
      LIMIT 1`,
      [lon, lat]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        error: `No data for this location yet (point ${lat.toFixed(4)}, ${lon.toFixed(4)} falls outside all seeded grid cells).`,
        lat,
        lon,
      });
    }

    const row = rows[0];
    return res.json({
      id: row.id,
      region_name: row.region_name,
      centroid: {
        lat: row.centroid_lat,
        lon: row.centroid_lon,
      },
      cell_parameters: row.solar_irradiance === null
        ? null
        : {
            solar_irradiance: row.solar_irradiance,
            wind_speed: row.wind_speed,
            elevation: row.elevation,
            slope: row.slope,
            water_distance_km: row.water_distance_km,
            water_type: row.water_type,
            population_density: row.population_density,
            population_density_local_10km: row.population_density_local_10km,
            major_city_distance_km: row.major_city_distance_km,
            seismic_zone: row.seismic_zone,
            land_cover_type: row.land_cover_type,
            grid_infra_distance_km: row.grid_infra_distance_km,
            border_distance_km: row.border_distance_km,
            last_updated: row.last_updated,
          },
    });
  } catch (err) {
    console.error('Failed to locate cell by coordinates:', err.message);
    return res.status(500).json({
      error: 'Failed to locate grid cell',
      detail: err.message,
    });
  }
});

router.get('/cells/:id/scores', async (req, res) => {
  const rawId = req.params.id;
  if (!/^\d+$/.test(rawId)) {
    return res.status(404).json({
      error: `Cell ${rawId} not found`,
    });
  }

  const cellId = Number(rawId);

  try {
    const cellResult = await pool.query(
      `SELECT
        id,
        region_name,
        ST_Y(centroid) AS lat,
        ST_X(centroid) AS lon
      FROM grid_cells
      WHERE id = $1`,
      [cellId]
    );

    if (cellResult.rows.length === 0) {
      return res.status(404).json({
        error: `Cell ${cellId} not found`,
      });
    }

    const scoreResult = await pool.query(
      `SELECT
        id,
        cell_id,
        plant_type,
        score,
        score_breakdown,
        excluded,
        exclusion_reason,
        computed_at
      FROM plant_scores
      WHERE cell_id = $1
      ORDER BY CASE plant_type
        WHEN 'solar' THEN 1
        WHEN 'wind' THEN 2
        WHEN 'hydro' THEN 3
        WHEN 'nuclear' THEN 4
        ELSE 5
      END`,
      [cellId]
    );

    const cell = cellResult.rows[0];
    return res.json({
      cell_id: cell.id,
      region_name: cell.region_name,
      lat: cell.lat,
      lon: cell.lon,
      scores: scoreResult.rows,
    });
  } catch (err) {
    console.error(`Failed to fetch scores for cell ${cellId}:`, err.message);
    return res.status(500).json({
      error: 'Failed to fetch cell scores',
      detail: err.message,
    });
  }
});

router.get('/best-locations', async (req, res) => {
  const plantType = parsePlantType(req.query.plant_type);
  if (!plantType) {
    return res.status(400).json({
      error: `Invalid or missing plant_type. Expected one of: ${VALID_PLANT_TYPES.join(', ')}`,
    });
  }

  let limit = 10;
  if (req.query.limit !== undefined) {
    const parsed = Number(req.query.limit);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return res.status(400).json({
        error: 'Invalid limit parameter; expected a positive integer',
      });
    }
    limit = Math.min(parsed, 100);
  }

  try {
    const { rows } = await pool.query(
      `SELECT
        gc.id AS cell_id,
        gc.region_name,
        ST_Y(gc.centroid) AS lat,
        ST_X(gc.centroid) AS lon,
        ps.plant_type,
        ps.score,
        ps.score_breakdown,
        ps.excluded,
        ps.computed_at
      FROM plant_scores ps
      JOIN grid_cells gc ON gc.id = ps.cell_id
      WHERE ps.plant_type = $1
        AND ps.excluded = FALSE
      ORDER BY ps.score DESC, gc.id ASC
      LIMIT $2`,
      [plantType, limit]
    );

    return res.json({
      plant_type: plantType,
      limit,
      locations: rows,
    });
  } catch (err) {
    console.error('Failed to fetch best locations:', err.message);
    return res.status(500).json({
      error: 'Failed to fetch best locations',
      detail: err.message,
    });
  }
});

router.get('/geocode/search', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (rawQuery.length < 2 || rawQuery.length > 200) {
    return res.status(400).json({
      error: 'Query parameter q must be between 2 and 200 characters',
    });
  }

  let limit = 5;
  if (req.query.limit !== undefined) {
    const parsedLimit = Number(req.query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return res.status(400).json({
        error: 'Invalid limit parameter; expected a positive integer',
      });
    }
    limit = Math.min(parsedLimit, 8);
  }

  try {
    const params = new URLSearchParams({
      q: rawQuery,
      format: 'jsonv2',
      addressdetails: '1',
      countrycodes: 'in,np,bt,bd,lk,pk',
      limit: String(limit),
    });

    const data = await enqueueNominatimRequest(async () => {
      const upstream = await fetch(`${NOMINATIM_BASE_URL}/search?${params.toString()}`, {
        headers: {
          'User-Agent': NOMINATIM_USER_AGENT,
          Accept: 'application/json',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
      });

      if (!upstream.ok) {
        const errText = await upstream.text();
        const err = new Error(`Nominatim search returned HTTP ${upstream.status}`);
        err.statusCode = 502;
        err.detail = errText.slice(0, 300);
        throw err;
      }
      return upstream.json();
    });

    const results = (Array.isArray(data) ? data : [])
      .map((item) => ({
        place_id: item.place_id,
        display_name: item.display_name,
        name: item.name || null,
        lat: Number(item.lat),
        lon: Number(item.lon),
        category: item.category || null,
        type: item.type || null,
        addresstype: item.addresstype || null,
        address: item.address || null,
      }))
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));

    return res.json({
      query: rawQuery,
      attribution: 'Search by OpenStreetMap Nominatim',
      results,
    });
  } catch (err) {
    console.error('Nominatim search failed:', err.message);
    return res.status(err.statusCode || 503).json({
      error: 'Location search via OpenStreetMap Nominatim failed',
      detail: err.detail || err.message,
    });
  }
});

router.get('/geocode/reverse', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);

  if (
    req.query.lat === undefined ||
    req.query.lon === undefined ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res.status(400).json({
      error: 'Invalid or missing lat/lon query parameters',
    });
  }

  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      format: 'jsonv2',
      addressdetails: '1',
    });

    const data = await enqueueNominatimRequest(async () => {
      const upstream = await fetch(`${NOMINATIM_BASE_URL}/reverse?${params.toString()}`, {
        headers: {
          'User-Agent': NOMINATIM_USER_AGENT,
          Accept: 'application/json',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
      });

      if (!upstream.ok) {
        const errText = await upstream.text();
        const err = new Error(`Nominatim reverse returned HTTP ${upstream.status}`);
        err.statusCode = 502;
        err.detail = errText.slice(0, 300);
        throw err;
      }
      return upstream.json();
    });

    if (data?.error) {
      return res.json({
        lat,
        lon,
        display_name: null,
        address: null,
        attribution: 'Search by OpenStreetMap Nominatim',
        notice: data.error,
      });
    }

    return res.json({
      lat,
      lon,
      display_name: data?.display_name || null,
      name: data?.name || null,
      addresstype: data?.addresstype || null,
      address: data?.address || null,
      attribution: 'Search by OpenStreetMap Nominatim',
    });
  } catch (err) {
    console.error('Nominatim reverse geocode failed:', err.message);
    return res.status(err.statusCode || 503).json({
      error: 'Reverse geocoding via OpenStreetMap Nominatim failed',
      detail: err.detail || err.message,
    });
  }
});

router.get('/historical-plants/nearby-or-similar', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const plantType = parsePlantType(req.query.type);

  if (
    req.query.lat === undefined ||
    req.query.lon === undefined ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res.status(400).json({
      error: 'Invalid or missing lat/lon query parameters; expected lat in [-90, 90] and lon in [-180, 180]',
    });
  }

  if (!plantType) {
    return res.status(400).json({
      error: `Invalid or missing type parameter. Expected one of: ${VALID_PLANT_TYPES.join(', ')}`,
    });
  }

  let limit = 5;
  if (req.query.limit !== undefined) {
    const parsedLimit = Number(req.query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return res.status(400).json({
        error: 'Invalid limit parameter; expected a positive integer',
      });
    }
    limit = Math.min(parsedLimit, 25);
  }

  try {
    const { rows } = await pool.query(
      `SELECT
        id,
        name,
        plant_type,
        capacity_mw,
        commissioning_year,
        lat,
        lon,
        ROUND(
          (
            ST_Distance(
              ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography,
              ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
            ) / 1000.0
          )::numeric,
          2
        )::double precision AS distance_km
      FROM historical_plants
      WHERE plant_type = $3
      ORDER BY distance_km ASC, capacity_mw DESC, id ASC
      LIMIT $4`,
      [lon, lat, plantType, limit]
    );

    return res.json({
      lat,
      lon,
      type: plantType,
      limit,
      plants: rows,
    });
  } catch (err) {
    console.error('Failed to fetch nearby historical plants:', err.message);
    return res.status(500).json({
      error: 'Failed to fetch nearby historical plants',
      detail: err.message,
    });
  }
});

router.get('/historical-plants', async (req, res) => {
  let plantType = null;
  if (req.query.type !== undefined && String(req.query.type).trim() !== '' && String(req.query.type).trim().toLowerCase() !== 'all') {
    plantType = parsePlantType(req.query.type);
    if (!plantType) {
      return res.status(400).json({
        error: `Invalid type parameter. Expected one of: ${VALID_PLANT_TYPES.join(', ')} (or omit for all)`,
      });
    }
  }

  const rawSort = req.query.sort !== undefined ? String(req.query.sort).trim().toLowerCase() : 'capacity_mw';
  const sortColumn = HISTORICAL_SORT_COLUMNS[rawSort];
  if (!sortColumn) {
    return res.status(400).json({
      error: `Invalid sort parameter. Expected one of: ${Object.keys(HISTORICAL_SORT_COLUMNS).join(', ')}`,
    });
  }

  const defaultOrder = rawSort === 'name' ? 'asc' : 'desc';
  const rawOrder = req.query.order !== undefined ? String(req.query.order).trim().toLowerCase() : defaultOrder;
  if (rawOrder !== 'asc' && rawOrder !== 'desc') {
    return res.status(400).json({
      error: "Invalid order parameter. Expected 'asc' or 'desc'",
    });
  }
  const sortDir = rawOrder === 'asc' ? 'ASC' : 'DESC';

  const forMapRaw = typeof req.query.for_map === 'string' ? req.query.for_map.trim().toLowerCase() : '';
  const forMap = forMapRaw === 'true' || forMapRaw === '1';

  let limit = 50;
  if (!forMap && req.query.limit !== undefined) {
    const parsedLimit = Number(req.query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return res.status(400).json({
        error: 'Invalid limit parameter; expected a positive integer',
      });
    }
    limit = Math.min(parsedLimit, 200);
  }

  let offset = 0;
  if (!forMap && req.query.offset !== undefined) {
    const parsedOffset = Number(req.query.offset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      return res.status(400).json({
        error: 'Invalid offset parameter; expected a non-negative integer',
      });
    }
    offset = parsedOffset;
  }

  try {
    const whereClause = plantType ? 'WHERE plant_type = $1' : '';
    const orderByExpr =
      sortColumn === 'name'
        ? `LOWER(name) ${sortDir}, capacity_mw DESC, id ASC`
        : `${sortColumn} ${sortDir} NULLS LAST, id ASC`;

    let plantsQuerySql;
    let queryParams;
    if (forMap) {
      plantsQuerySql = `SELECT
          id,
          name,
          plant_type,
          capacity_mw,
          commissioning_year,
          lat,
          lon
        FROM historical_plants
        ${whereClause}
        ORDER BY ${orderByExpr}`;
      queryParams = plantType ? [plantType] : [];
    } else {
      queryParams = plantType ? [plantType, limit, offset] : [limit, offset];
      const limitIdx = plantType ? '$2' : '$1';
      const offsetIdx = plantType ? '$3' : '$2';
      plantsQuerySql = `SELECT
          id,
          name,
          plant_type,
          capacity_mw,
          commissioning_year,
          lat,
          lon
        FROM historical_plants
        ${whereClause}
        ORDER BY ${orderByExpr}
        LIMIT ${limitIdx} OFFSET ${offsetIdx}`;
    }

    const [plantsResult, countsResult] = await Promise.all([
      pool.query(plantsQuerySql, queryParams),
      pool.query(
        `SELECT plant_type, COUNT(*)::integer AS cnt
        FROM historical_plants
        GROUP BY plant_type`
      ),
    ]);

    const countsByType = { all: 0, solar: 0, wind: 0, hydro: 0, nuclear: 0 };
    for (const row of countsResult.rows) {
      if (row.plant_type in countsByType) {
        countsByType[row.plant_type] = row.cnt;
      }
      countsByType.all += row.cnt;
    }

    const total = plantType ? (countsByType[plantType] || 0) : countsByType.all;

    return res.json({
      plants: plantsResult.rows,
      total,
      counts_by_type: countsByType,
      type: plantType,
      for_map: forMap,
      sort: rawSort,
      order: rawOrder,
      limit: forMap ? total : limit,
      offset: forMap ? 0 : offset,
    });
  } catch (err) {
    console.error('Failed to fetch historical plants:', err.message);
    return res.status(500).json({
      error: 'Failed to fetch historical plants',
      detail: err.message,
    });
  }
});

module.exports = router;
