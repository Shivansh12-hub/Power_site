const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:3001';
const MIN_NOMINATIM_INTERVAL_MS = 1100;

let geocodeQueueTail = Promise.resolve();
let lastGeocodeRequestAt = 0;

/**
 * Pace client-side Nominatim geocode calls at <= ~0.9 req/s (complements input
 * debouncing and the backend's serialized User-Agent relay).
 */
function scheduleGeocodeTask(taskFn, signal) {
  const scheduled = geocodeQueueTail.then(async () => {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const elapsed = Date.now() - lastGeocodeRequestAt;
    if (elapsed < MIN_NOMINATIM_INTERVAL_MS) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, MIN_NOMINATIM_INTERVAL_MS - elapsed);

        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        };

        signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    lastGeocodeRequestAt = Date.now();
    return taskFn();
  });

  geocodeQueueTail = scheduled.catch(() => {});
  return scheduled;
}

async function requestJson(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, options);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new Error(`Cannot reach backend at ${API_BASE_URL} — is it running?`);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const err = new Error(
      body?.detail
        ? `${body.error}: ${body.detail}`
        : body?.error || `Request failed with HTTP ${response.status}`
    );
    err.status = response.status;
    err.body = body;
    throw err;
  }

  return body;
}

export async function fetchCells() {
  const data = await requestJson('/api/cells');
  return data.cells || [];
}

export async function fetchCellScoresByType(plantType) {
  const params = new URLSearchParams({ plant_type: plantType });
  const data = await requestJson(`/api/cells/scores-by-type?${params.toString()}`);
  return data.cells || [];
}

export async function fetchBestLocations(plantType, limit = 10) {
  const params = new URLSearchParams({
    plant_type: plantType,
    limit: String(limit),
  });
  const data = await requestJson(`/api/best-locations?${params.toString()}`);
  return data.locations || [];
}

export async function fetchCellScores(cellId) {
  return requestJson(`/api/cells/${cellId}/scores`);
}

export async function locateCell(lat, lon) {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
  });
  try {
    const data = await requestJson(`/api/cells/locate?${params.toString()}`);
    return { found: true, cell: data };
  } catch (err) {
    if (err.status === 404) {
      return {
        found: false,
        lat,
        lon,
        message: err.message || 'No data for this location yet.',
      };
    }
    throw err;
  }
}

export async function searchLocations(query, { limit = 5, signal } = {}) {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  if (trimmed.length < 2) return [];
  const params = new URLSearchParams({
    q: trimmed,
    limit: String(limit),
  });
  return scheduleGeocodeTask(async () => {
    const data = await requestJson(`/api/geocode/search?${params.toString()}`, { signal });
    return data.results || [];
  }, signal);
}

export async function reverseGeocodePoint(lat, lon, { signal } = {}) {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
  });
  return scheduleGeocodeTask(
    () => requestJson(`/api/geocode/reverse?${params.toString()}`, { signal }),
    signal
  );
}

export async function scorePointLive(lat, lon, { signal } = {}) {
  return requestJson('/api/score-point', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lon }),
    signal,
  });
}

export async function fetchHistoricalPlants({
  type = '',
  sort = 'capacity_mw',
  order,
  limit = 50,
  offset = 0,
  forMap = false,
  signal,
} = {}) {
  const params = new URLSearchParams();
  if (type && type !== 'all') params.set('type', type);
  if (forMap) {
    params.set('for_map', 'true');
  } else {
    if (sort) params.set('sort', sort);
    if (order) params.set('order', order);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
  }
  return requestJson(`/api/historical-plants?${params.toString()}`, { signal });
}

export async function fetchNearbyHistoricalPlants({ lat, lon, type, limit = 5, signal } = {}) {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    type: String(type),
    limit: String(limit),
  });
  return requestJson(`/api/historical-plants/nearby-or-similar?${params.toString()}`, { signal });
}
