import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import {
  CircleMarker,
  MapContainer,
  Marker,
  Popup,
  Rectangle,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import {
  fetchBestLocations,
  fetchCells,
  fetchCellScores,
  fetchCellScoresByType,
  locateCell,
  reverseGeocodePoint,
  scorePointLive,
  searchLocations,
} from '../api';
import {
  DISPLAY_PARAMETER_KEYS,
  PARAMETER_METADATA,
  build50kmBoxBounds,
  formatCacheKey,
  formatParamValue,
  normalizeLiveScoreResult,
} from '../utils/spatialUtils';

const INDIA_CENTER = [22.5, 79.0];
const DEFAULT_ZOOM = 5;
const SEARCH_DEBOUNCE_MS = 650;

const PLANT_OPTIONS = [
  { value: '', label: 'All cells (select plant type)' },
  { value: 'solar', label: 'Solar' },
  { value: 'wind', label: 'Wind' },
  { value: 'hydro', label: 'Hydro' },
  { value: 'nuclear', label: 'Nuclear' },
];

function getScoreColor(score) {
  if (score >= 80) return { color: '#14532d', fillColor: '#16a34a' };
  if (score >= 60) return { color: '#78350f', fillColor: '#eab308' };
  return { color: '#7c2d12', fillColor: '#f97316' };
}

function formatPlantLabel(plantType) {
  if (!plantType) return '';
  return plantType.charAt(0).toUpperCase() + plantType.slice(1);
}

function sortScoresRanked(scores) {
  return [...scores].sort((a, b) => {
    if (a.excluded !== b.excluded) return a.excluded ? 1 : -1;
    return b.score - a.score;
  });
}

function formatDurationSeconds(ms) {
  if (!Number.isFinite(ms)) return null;
  return `${(ms / 1000).toFixed(1)}s`;
}

function MapClickHandler({ active, onMapClick }) {
  useMapEvents({
    click(e) {
      if (active) {
        onMapClick(e.latlng.lat, e.latlng.lng);
      }
    },
  });
  return null;
}

function MapSizeSync({ modeParam, hasError }) {
  const map = useMap();

  useEffect(() => {
    const sync = () => {
      map.invalidateSize({ pan: false });
    };

    const rafId = requestAnimationFrame(sync);
    const timeoutId = setTimeout(sync, 100);

    const container = map.getContainer();
    const parent = container?.parentElement;
    let observer;
    if (typeof ResizeObserver !== 'undefined' && parent) {
      observer = new ResizeObserver(sync);
      observer.observe(parent);
    }

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      if (observer) observer.disconnect();
    };
  }, [map, modeParam, hasError]);

  return null;
}

function MapViewportController({ viewportTarget }) {
  const map = useMap();

  useEffect(() => {
    if (!viewportTarget?.bounds) return;
    map.fitBounds(viewportTarget.bounds, {
      padding: [48, 48],
      maxZoom: 9,
      animate: true,
    });
  }, [map, viewportTarget]);

  return null;
}

function ScoreBreakdownList({ scoreBreakdown, unavailableSet }) {
  const entries = Object.entries(scoreBreakdown || {});
  if (entries.length === 0) return null;

  return (
    <ul className="breakdown-list">
      {entries.map(([param, points]) => {
        const meta = PARAMETER_METADATA[param];
        const isUnavailable = unavailableSet.has(param);

        return (
          <li key={param}>
            <div className="param-label-col">
              <span className="param-name">{meta?.label || param}</span>
              {meta?.sourceName && (
                <a
                  href={meta.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="param-source-link"
                  title={`Data source: ${meta.sourceName}`}
                >
                  {meta.sourceName}
                </a>
              )}
            </div>
            {isUnavailable ? (
              <span className="param-points param-unavailable">
                data unavailable for this location
              </span>
            ) : (
              <span className="param-points">{points} pts</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SiteParametersList({ parameters, unavailableSet }) {
  if (!parameters) return null;

  return (
    <div className="other-plants">
      <h3>Site Parameters</h3>
      <ul className="breakdown-list">
        {DISPLAY_PARAMETER_KEYS.map((key) => {
          const meta = PARAMETER_METADATA[key];
          const isUnavailable = unavailableSet.has(key);
          const rawValue = parameters[key];
          const formatted = formatParamValue(key, rawValue);

          return (
            <li key={key}>
              <div className="param-label-col">
                <span className="param-name">{meta?.label || key}</span>
                {meta?.sourceName && (
                  <a
                    href={meta.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="param-source-link"
                  >
                    {meta.sourceName}
                  </a>
                )}
              </div>
              {isUnavailable ? (
                <span className="param-points param-unavailable">
                  data unavailable for this location
                </span>
              ) : (
                <span className="param-points">{formatted ?? 'None'}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function ExplorePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get('mode') === 'location' ? 'location' : 'plant';

  const [cells, setCells] = useState([]);
  const [plantType, setPlantType] = useState('');
  const [scoresByCell, setScoresByCell] = useState([]);
  const [bestLocations, setBestLocations] = useState([]);
  const [showExcluded, setShowExcluded] = useState(true);

  const [inspectMode, setInspectMode] = useState(modeParam === 'location');

  // Search box state (Mode 1 Nominatim location search)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);

  // Mode 1 confirmation + live analysis state
  const [pendingSelection, setPendingSelection] = useState(null);
  const [analyzingLive, setAnalyzingLive] = useState(false);
  const [analyzingTarget, setAnalyzingTarget] = useState(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [liveError, setLiveError] = useState(null);
  const [viewportTarget, setViewportTarget] = useState(null);

  // Unified location inspection state used by BOTH Mode 1 live points and Mode 2 seeded cells
  const [selectedCellId, setSelectedCellId] = useState(null);
  const [locationDetails, setLocationDetails] = useState(null);

  const [loadingMap, setLoadingMap] = useState(true);
  const [loadingRankings, setLoadingRankings] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState(null);

  // Session-only in-memory cache keyed by rounded "lat,lon".
  // Intentionally NOT saved to localStorage/sessionStorage so repeat clicks in one
  // browser session reuse results cleanly while fresh reloads recompute live data.
  const liveCacheRef = useRef(new Map());

  const searchContainerRef = useRef(null);
  const skipNextAutoSearchRef = useRef(false);
  const searchAbortRef = useRef(null);
  const reverseAbortRef = useRef(null);
  const analyzeAbortRef = useRef(null);
  const reverseSeqRef = useRef(0);

  useEffect(() => {
    const nextInspect = modeParam === 'location';
    setInspectMode(nextInspect);
    if (!nextInspect) {
      reverseAbortRef.current?.abort();
      analyzeAbortRef.current?.abort();
      setPendingSelection(null);
      setAnalyzingLive(false);
      setAnalyzingTarget(null);
      setLiveError(null);
      setShowSearchDropdown(false);
    }
  }, [modeParam]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      reverseAbortRef.current?.abort();
      analyzeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSearchDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!analyzingLive) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = performance.now();
    const timer = setInterval(() => {
      setElapsedSeconds((performance.now() - startedAt) / 1000);
    }, 100);
    return () => clearInterval(timer);
  }, [analyzingLive]);

  const switchMode = (nextMode) => {
    setSearchParams({ mode: nextMode });
  };

  const loadCells = useCallback(async () => {
    setLoadingMap(true);
    setError(null);
    try {
      const data = await fetchCells();
      setCells(data);
    } catch (err) {
      setError(err.message || 'Cannot reach backend, is it running?');
    } finally {
      setLoadingMap(false);
    }
  }, []);

  useEffect(() => {
    loadCells();
  }, [loadCells]);

  useEffect(() => {
    if (!plantType) {
      setScoresByCell([]);
      setBestLocations([]);
      return;
    }

    let cancelled = false;
    async function loadTypeData() {
      setLoadingRankings(true);
      setError(null);
      try {
        const [allCellScores, topRanked] = await Promise.all([
          fetchCellScoresByType(plantType),
          fetchBestLocations(plantType, 10),
        ]);
        if (!cancelled) {
          setScoresByCell(allCellScores);
          setBestLocations(topRanked);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load cell suitability data.');
        }
      } finally {
        if (!cancelled) {
          setLoadingRankings(false);
        }
      }
    }

    loadTypeData();
    return () => {
      cancelled = true;
    };
  }, [plantType]);

  const runPlaceSearch = useCallback(async (queryText) => {
    const trimmed = queryText.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearchError(null);
      setSearchingPlaces(false);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearchingPlaces(true);
    setSearchError(null);
    setShowSearchDropdown(true);

    try {
      const results = await searchLocations(trimmed, {
        limit: 5,
        signal: controller.signal,
      });
      setSearchResults(results);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setSearchResults([]);
      setSearchError(err.message || 'Location search failed.');
    } finally {
      if (searchAbortRef.current === controller) {
        setSearchingPlaces(false);
      }
    }
  }, []);

  // Debounce typing in Mode 1 search input so Nominatim never receives per-keystroke spikes
  useEffect(() => {
    if (!inspectMode) return;
    if (skipNextAutoSearchRef.current) {
      skipNextAutoSearchRef.current = false;
      return;
    }

    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchError(null);
      setSearchingPlaces(false);
      return;
    }

    const timer = setTimeout(() => {
      runPlaceSearch(trimmed);
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchQuery, inspectMode, runPlaceSearch]);

  const beginPendingSelection = useCallback(
    async (lat, lon, { initialName = null, fitMap = false } = {}) => {
      reverseAbortRef.current?.abort();
      analyzeAbortRef.current?.abort();

      const controller = new AbortController();
      reverseAbortRef.current = controller;
      const seqId = ++reverseSeqRef.current;

      const bounds = build50kmBoxBounds(lat, lon);
      setSelectedCellId(null);
      setLocationDetails(null);
      setAnalyzingLive(false);
      setAnalyzingTarget(null);
      setLiveError(null);
      setError(null);
      setShowSearchDropdown(false);

      if (fitMap) {
        setViewportTarget({ bounds, key: Date.now() });
      }

      setPendingSelection({
        lat,
        lon,
        bounds,
        placeName: initialName,
        resolvingName: true,
        geocodeNotice: null,
      });

      try {
        const rev = await reverseGeocodePoint(lat, lon, { signal: controller.signal });
        if (seqId !== reverseSeqRef.current) return;

        setPendingSelection((prev) =>
          prev
            ? {
                ...prev,
                placeName: rev?.display_name || initialName || null,
                resolvingName: false,
                geocodeNotice: rev?.notice || null,
              }
            : null
        );
      } catch (err) {
        if (err?.name === 'AbortError' || seqId !== reverseSeqRef.current) return;
        setPendingSelection((prev) =>
          prev
            ? {
                ...prev,
                resolvingName: false,
                geocodeNotice: 'Reverse lookup unavailable; using coordinates directly.',
              }
            : null
        );
      }
    },
    []
  );

  const handleMapInspectClick = useCallback(
    (lat, lon) => {
      beginPendingSelection(lat, lon, { fitMap: false });
    },
    [beginPendingSelection]
  );

  const handleSelectSearchSuggestion = (item) => {
    skipNextAutoSearchRef.current = true;
    setSearchQuery(item.name || item.display_name);
    setShowSearchDropdown(false);
    beginPendingSelection(item.lat, item.lon, {
      initialName: item.display_name,
      fitMap: true,
    });
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    runPlaceSearch(searchQuery);
  };

  const handleCancelPending = () => {
    reverseAbortRef.current?.abort();
    analyzeAbortRef.current?.abort();
    setPendingSelection(null);
    setAnalyzingLive(false);
    setAnalyzingTarget(null);
    setLiveError(null);
  };

  const handleConfirmAndAnalyze = async () => {
    if (!pendingSelection) return;

    const target = pendingSelection;
    const cacheKey = formatCacheKey(target.lat, target.lon);
    const displayPlace =
      target.placeName ||
      `Selected coordinate (${target.lat.toFixed(4)}°N, ${target.lon.toFixed(4)}°E)`;

    const cached = liveCacheRef.current.get(cacheKey);
    if (cached) {
      setPendingSelection(null);
      setLiveError(null);
      setLocationDetails({
        ...cached,
        title: target.placeName || cached.title,
        fromSessionCache: true,
      });
      return;
    }

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;

    setPendingSelection(null);
    setAnalyzingTarget(target);
    setAnalyzingLive(true);
    setLiveError(null);
    setError(null);

    try {
      const payload = await scorePointLive(target.lat, target.lon, {
        signal: controller.signal,
      });
      const normalized = normalizeLiveScoreResult(payload, displayPlace);
      liveCacheRef.current.set(cacheKey, normalized);
      setLocationDetails({
        ...normalized,
        fromSessionCache: false,
      });
      setAnalyzingTarget(null);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setPendingSelection(target);
      setAnalyzingTarget(null);
      setLiveError(err.message || 'Live spatial analysis failed.');
    } finally {
      if (analyzeAbortRef.current === controller) {
        setAnalyzingLive(false);
      }
    }
  };

  const cellScoreById = useMemo(() => {
    const map = new Map();
    scoresByCell.forEach((row) => {
      map.set(row.cell_id, row);
    });
    return map;
  }, [scoresByCell]);

  const topRankedByCellId = useMemo(() => {
    const map = new Map();
    bestLocations.forEach((loc, idx) => {
      map.set(loc.cell_id, { ...loc, rank: idx + 1 });
    });
    return map;
  }, [bestLocations]);

  const handleSelectCell = useCallback(async (cell) => {
    setPendingSelection(null);
    setAnalyzingLive(false);
    setAnalyzingTarget(null);
    setLiveError(null);
    setSelectedCellId(cell.id);
    setLoadingDetails(true);
    setError(null);

    try {
      const [details, located] = await Promise.all([
        fetchCellScores(cell.id),
        locateCell(cell.lat, cell.lon).catch(() => null),
      ]);

      const cellParams =
        located?.found && located.cell?.id === cell.id ? located.cell.cell_parameters : null;

      setLocationDetails({
        sourceType: 'seeded',
        title: details.region_name || `Cell #${details.cell_id}`,
        lat: details.lat,
        lon: details.lon,
        bounds: build50kmBoxBounds(details.lat, details.lon),
        scores: details.scores || [],
        parameters: cellParams,
        unavailableParameters: [],
        timing: null,
        fromSessionCache: false,
      });
    } catch (err) {
      setError(err.message || 'Failed to fetch cell score breakdown.');
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  const closeDetailPanel = () => {
    reverseAbortRef.current?.abort();
    analyzeAbortRef.current?.abort();
    setSelectedCellId(null);
    setLocationDetails(null);
    setPendingSelection(null);
    setAnalyzingLive(false);
    setAnalyzingTarget(null);
    setLiveError(null);
  };

  const unavailableSet = useMemo(
    () => new Set(locationDetails?.unavailableParameters || []),
    [locationDetails]
  );

  const selectedPlantScore = useMemo(() => {
    if (!locationDetails?.scores || !plantType) return null;
    return locationDetails.scores.find((s) => s.plant_type === plantType) || null;
  }, [locationDetails, plantType]);

  const rankedAllScores = useMemo(() => {
    if (!locationDetails?.scores) return [];
    return sortScoresRanked(locationDetails.scores);
  }, [locationDetails]);

  const activeBoxOverlay = pendingSelection
    ? {
        lat: pendingSelection.lat,
        lon: pendingSelection.lon,
        bounds: pendingSelection.bounds,
        state: 'pending',
      }
    : analyzingTarget
      ? {
          lat: analyzingTarget.lat,
          lon: analyzingTarget.lon,
          bounds: analyzingTarget.bounds,
          state: 'analyzing',
        }
      : locationDetails?.sourceType === 'live'
        ? {
            lat: locationDetails.lat,
            lon: locationDetails.lon,
            bounds: locationDetails.bounds,
            state: 'complete',
          }
        : null;

  const showSidePanel =
    selectedCellId !== null ||
    pendingSelection !== null ||
    analyzingLive ||
    locationDetails !== null ||
    loadingDetails;
  const showAllPlantsComparison = inspectMode || !plantType;
  const isLoading = loadingMap || loadingRankings || loadingDetails || analyzingLive;

  return (
    <div className="explore-shell">
      <div className="explore-toolbar">
        <div className="mode-tabs" role="tablist" aria-label="Exploration mode">
          <button
            type="button"
            id="mode-by-location"
            role="tab"
            aria-selected={modeParam === 'location'}
            className={modeParam === 'location' ? 'mode-tab active' : 'mode-tab'}
            onClick={() => switchMode('location')}
          >
            By Location
          </button>
          <button
            type="button"
            id="mode-by-plant"
            role="tab"
            aria-selected={modeParam === 'plant'}
            className={modeParam === 'plant' ? 'mode-tab active' : 'mode-tab'}
            onClick={() => switchMode('plant')}
          >
            By Plant Type
          </button>
        </div>

        {inspectMode ? (
          <div className="location-search-area" ref={searchContainerRef}>
            <form className="location-search-form" onSubmit={handleSearchSubmit}>
              <input
                type="search"
                id="location-search-input"
                className="location-search-input"
                placeholder="Search city, district, or region (e.g. Nagpur, Surat)..."
                value={searchQuery}
                onFocus={() => {
                  if (searchResults.length > 0 || searchError) {
                    setShowSearchDropdown(true);
                  }
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setShowSearchDropdown(false);
                  }
                }}
                aria-label="Search location across India"
              />
              <button
                type="submit"
                id="location-search-btn"
                className="search-submit-btn"
                disabled={searchingPlaces || searchQuery.trim().length < 2}
              >
                {searchingPlaces ? 'Searching...' : 'Search'}
              </button>
            </form>

            <span className="nominatim-attribution">
              Search by{' '}
              <a
                href="https://nominatim.openstreetmap.org"
                target="_blank"
                rel="noreferrer"
              >
                OpenStreetMap Nominatim
              </a>{' '}
              · or click anywhere on the map
            </span>

            {showSearchDropdown && (
              <div className="search-dropdown" role="listbox" aria-label="Location suggestions">
                {searchingPlaces && (
                  <div className="search-dropdown-status">
                    Searching OpenStreetMap Nominatim...
                  </div>
                )}
                {!searchingPlaces && searchError && (
                  <div className="search-dropdown-error">{searchError}</div>
                )}
                {!searchingPlaces && !searchError && searchResults.length === 0 && (
                  <div className="search-dropdown-status">
                    No matching places found for &ldquo;{searchQuery.trim()}&rdquo;.
                  </div>
                )}
                {!searchingPlaces &&
                  !searchError &&
                  searchResults.map((item) => (
                    <button
                      type="button"
                      key={item.place_id}
                      className="search-result-item"
                      onClick={() => handleSelectSearchSuggestion(item)}
                    >
                      <span className="search-result-name">{item.display_name}</span>
                      <span className="search-result-coords">
                        {item.lat.toFixed(3)}°N, {item.lon.toFixed(3)}°E
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <span className="mode-hint">
            Mode 2: Choose a plant type to rank and highlight candidate grid cells.
          </span>
        )}

        <div className="controls">
          {!inspectMode && (
            <>
              <label htmlFor="plant-type-select" className="control-label">
                Plant Type
              </label>
              <select
                id="plant-type-select"
                value={plantType}
                onChange={(e) => setPlantType(e.target.value)}
                className="select-input"
              >
                {PLANT_OPTIONS.map((opt) => (
                  <option key={opt.value || 'all'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              {plantType && (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={showExcluded}
                    onChange={(e) => setShowExcluded(e.target.checked)}
                  />
                  Show excluded cells
                </label>
              )}
            </>
          )}

          {isLoading && <span className="status-badge">Loading...</span>}
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={loadCells} className="retry-btn">
            Retry
          </button>
        </div>
      )}

      <main className={`map-area ${inspectMode ? 'inspect-cursor' : ''}`}>
        <MapContainer
          center={INDIA_CENTER}
          zoom={DEFAULT_ZOOM}
          className="leaflet-full"
          style={{ width: '100%', height: '100%', minHeight: '420px' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapSizeSync modeParam={modeParam} hasError={Boolean(error)} />
          <MapViewportController viewportTarget={viewportTarget} />
          <MapClickHandler active={inspectMode} onMapClick={handleMapInspectClick} />

          {cells.map((cell) => {
            const onMarkerClick = (e) => {
              if (inspectMode) {
                L.DomEvent.stopPropagation(e);
                handleMapInspectClick(e.latlng.lat, e.latlng.lng);
              } else {
                handleSelectCell(cell);
              }
            };

            if (inspectMode || !plantType) {
              return (
                <Marker
                  key={cell.id}
                  position={[cell.lat, cell.lon]}
                  eventHandlers={{ click: onMarkerClick }}
                >
                  <Tooltip direction="top" offset={[0, -24]}>
                    {cell.region_name || `Cell #${cell.id}`}
                  </Tooltip>
                  {!inspectMode && (
                    <Popup>
                      <strong>{cell.region_name || `Cell #${cell.id}`}</strong>
                      <br />
                      Select a plant type or inspect the side panel.
                    </Popup>
                  )}
                </Marker>
              );
            }

            const status = cellScoreById.get(cell.id);
            const topRanked = topRankedByCellId.get(cell.id);

            const isExcluded = status ? status.excluded === true : false;
            const hasScore = status && status.score !== null && status.score !== undefined;

            if (isExcluded && !showExcluded) {
              return null;
            }

            if (isExcluded) {
              return (
                <CircleMarker
                  key={`${plantType}-${cell.id}`}
                  center={[cell.lat, cell.lon]}
                  radius={9}
                  pathOptions={{
                    color: '#475569',
                    fillColor: '#94a3b8',
                    fillOpacity: 0.4,
                    weight: 2,
                    dashArray: '4 3',
                  }}
                  eventHandlers={{ click: onMarkerClick }}
                >
                  <Tooltip direction="top">
                    {cell.region_name} — Excluded ({formatPlantLabel(plantType)})
                  </Tooltip>
                  <Popup>
                    <strong>{cell.region_name}</strong>
                    <br />
                    Excluded for {formatPlantLabel(plantType)} (see panel for reason)
                  </Popup>
                </CircleMarker>
              );
            }

            const numericScore = hasScore ? status.score : 0;
            const palette = hasScore
              ? getScoreColor(numericScore)
              : { color: '#334155', fillColor: '#64748b' };
            const radius = topRanked ? Math.max(13, Math.round(11 + numericScore / 10)) : 11;

            return (
              <Fragment key={`${plantType}-${cell.id}`}>
                {topRanked && (
                  <CircleMarker
                    center={[cell.lat, cell.lon]}
                    radius={radius + 5}
                    interactive={false}
                    pathOptions={{
                      color: '#f59e0b',
                      fill: false,
                      weight: 3,
                      opacity: 0.95,
                    }}
                  />
                )}
                <CircleMarker
                  center={[cell.lat, cell.lon]}
                  radius={radius}
                  pathOptions={{
                    color: selectedCellId === cell.id ? '#0f172a' : palette.color,
                    fillColor: palette.fillColor,
                    fillOpacity: 0.85,
                    weight: selectedCellId === cell.id ? 3 : 2,
                  }}
                  eventHandlers={{ click: onMarkerClick }}
                >
                  <Tooltip direction="top">
                    {topRanked ? `★ #${topRanked.rank} ` : ''}
                    {cell.region_name} — {hasScore ? `${numericScore}/100` : 'Unscored'}
                  </Tooltip>
                  <Popup>
                    <strong>{cell.region_name}</strong>
                    <br />
                    {formatPlantLabel(plantType)} Score: <strong>{numericScore}</strong> / 100
                    {topRanked ? ` (Top 10 Rank #${topRanked.rank})` : ''}
                  </Popup>
                </CircleMarker>
              </Fragment>
            );
          })}

          {activeBoxOverlay && (
            <>
              <Rectangle
                bounds={activeBoxOverlay.bounds}
                interactive={false}
                pathOptions={
                  activeBoxOverlay.state === 'complete'
                    ? {
                        color: '#0f766e',
                        fillColor: '#14b8a6',
                        fillOpacity: 0.14,
                        weight: 2.5,
                      }
                    : {
                        color: '#2563eb',
                        fillColor: '#3b82f6',
                        fillOpacity: 0.14,
                        weight: 2,
                        dashArray: '6 4',
                      }
                }
              />
              <CircleMarker
                center={[activeBoxOverlay.lat, activeBoxOverlay.lon]}
                radius={7}
                interactive={false}
                pathOptions={{
                  color: activeBoxOverlay.state === 'complete' ? '#0f766e' : '#1d4ed8',
                  fillColor: activeBoxOverlay.state === 'complete' ? '#2dd4bf' : '#60a5fa',
                  fillOpacity: 0.95,
                  weight: 3,
                }}
              >
                <Tooltip direction="top">
                  {activeBoxOverlay.state === 'pending'
                    ? 'Pending ~50 km analysis box'
                    : activeBoxOverlay.state === 'analyzing'
                      ? 'Analyzing ~50 km box...'
                      : 'Analyzed ~50 km box'}
                </Tooltip>
              </CircleMarker>
            </>
          )}
        </MapContainer>

        {!inspectMode && plantType && (
          <div className="legend-card">
            <div className="legend-title">{formatPlantLabel(plantType)} Suitability</div>
            <div className="legend-item">
              <span className="swatch" style={{ background: '#16a34a' }} />
              High (80–100)
            </div>
            <div className="legend-item">
              <span className="swatch" style={{ background: '#eab308' }} />
              Moderate (60–79)
            </div>
            <div className="legend-item">
              <span className="swatch" style={{ background: '#f97316' }} />
              Low (&lt; 60)
            </div>
            <div className="legend-item">
              <span className="swatch swatch-top-rank" />
              Top 10 Ranked Highlight
            </div>
            <div className="legend-item">
              <span className="swatch swatch-excluded" />
              Excluded / Unsuitable
            </div>
          </div>
        )}

        {showSidePanel && (
          <aside className="detail-panel" aria-label="Cell score details">
            <div className="detail-header">
              <h2>
                {pendingSelection
                  ? 'Confirm Analysis Area'
                  : analyzingLive
                    ? 'Analyzing Location...'
                    : locationDetails?.title || `Cell #${selectedCellId ?? ''}`}
              </h2>
              <button
                type="button"
                className="close-btn"
                onClick={closeDetailPanel}
                aria-label="Close details"
              >
                ×
              </button>
            </div>

            {pendingSelection && (
              <div className="confirm-panel" role="region" aria-label="Location confirmation">
                <p className="coords">
                  Selected Point: {pendingSelection.lat.toFixed(4)}°N,{' '}
                  {pendingSelection.lon.toFixed(4)}°E
                </p>

                <div className="confirm-card">
                  {pendingSelection.resolvingName ? (
                    <p className="confirm-title">
                      Resolving place name via OpenStreetMap Nominatim... (
                      {pendingSelection.lat.toFixed(4)}, {pendingSelection.lon.toFixed(4)})
                    </p>
                  ) : (
                    <p className="confirm-title">
                      You selected:{' '}
                      <strong>
                        {pendingSelection.placeName || 'Custom Coordinate'}
                      </strong>{' '}
                      ({pendingSelection.lat.toFixed(4)}, {pendingSelection.lon.toFixed(4)})
                    </p>
                  )}

                  {pendingSelection.geocodeNotice && (
                    <p className="confirm-subnote">{pendingSelection.geocodeNotice}</p>
                  )}

                  <p className="confirm-footprint-note">
                    The dashed <strong>~50 km × 50 km</strong> box on the map shows the exact
                    area that will be sampled across solar, wind, terrain, water, land cover,
                    population, seismic, and grid datasets.
                  </p>

                  {liveError && (
                    <div className="exclusion-box" role="alert" style={{ marginBottom: '10px' }}>
                      <strong>Analysis Error:</strong>
                      <p>{liveError}</p>
                    </div>
                  )}

                  <div className="confirm-actions">
                    <button
                      type="button"
                      id="confirm-analyze-btn"
                      className="btn btn-primary confirm-btn"
                      onClick={handleConfirmAndAnalyze}
                      disabled={pendingSelection.resolvingName}
                    >
                      Confirm &amp; Analyze
                    </button>
                    <button
                      type="button"
                      id="choose-different-btn"
                      className="btn btn-secondary confirm-btn"
                      onClick={handleCancelPending}
                    >
                      Choose a different location
                    </button>
                  </div>
                </div>
              </div>
            )}

            {analyzingLive && (
              <div className="live-loading-card" role="status" aria-live="polite">
                <div className="live-loading-header">
                  <span className="spinner-dot" aria-hidden="true" />
                  <strong>
                    Analyzing real satellite and government data for this location...
                  </strong>
                </div>
                <p className="live-elapsed">
                  Elapsed: <strong>{elapsedSeconds.toFixed(1)}s</strong>
                </p>
                <p className="confirm-footprint-note">
                  Evaluating Global Solar Atlas, NASA POWER wind climatology, SRTM30m slope,
                  ESA WorldCover, WorldPop population density, rivers, BIS seismic zone &amp; OSM
                  power infrastructure for{' '}
                  <strong>{analyzingTarget?.placeName || 'selected coordinates'}</strong>.
                </p>
              </div>
            )}

            {!pendingSelection && !analyzingLive && loadingDetails && (
              <p className="muted">Loading location scores...</p>
            )}

            {!pendingSelection && !analyzingLive && !loadingDetails && locationDetails && (
              <>
                <p className="coords">
                  Coordinates: {locationDetails.lat.toFixed(4)}°N,{' '}
                  {locationDetails.lon.toFixed(4)}°E
                </p>

                {locationDetails.timing && (
                  <p className="live-timing-note">
                    {locationDetails.fromSessionCache
                      ? `Loaded from session cache (live computation took ${formatDurationSeconds(
                          locationDetails.timing.total_ms
                        )})`
                      : `Live satellite & GIS analysis completed in ${formatDurationSeconds(
                          locationDetails.timing.total_ms
                        )}`}
                  </p>
                )}

                {!showAllPlantsComparison && selectedPlantScore && (
                  <div className="selected-score-box">
                    <div className="score-headline">
                      <span>{formatPlantLabel(plantType)} Score</span>
                      <strong
                        className={selectedPlantScore.excluded ? 'badge-excluded' : 'badge-score'}
                      >
                        {selectedPlantScore.excluded
                          ? 'EXCLUDED (0)'
                          : `${selectedPlantScore.score} / 100`}
                      </strong>
                    </div>

                    {selectedPlantScore.excluded ? (
                      <div className="exclusion-box">
                        <strong>Exclusion Reason:</strong>
                        <p>{selectedPlantScore.exclusion_reason}</p>
                      </div>
                    ) : (
                      <div className="breakdown-section">
                        <h3>Score Breakdown</h3>
                        <ScoreBreakdownList
                          scoreBreakdown={selectedPlantScore.score_breakdown}
                          unavailableSet={unavailableSet}
                        />
                      </div>
                    )}

                    <div className="other-plants">
                      <h3>All Plant Types</h3>
                      <ul className="summary-list">
                        {rankedAllScores.map((s) => (
                          <li
                            key={s.plant_type}
                            className={s.plant_type === plantType ? 'active-row' : ''}
                          >
                            <span>{formatPlantLabel(s.plant_type)}</span>
                            <span>{s.excluded ? 'Excluded' : `${s.score}`}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <SiteParametersList
                      parameters={locationDetails.parameters}
                      unavailableSet={unavailableSet}
                    />
                  </div>
                )}

                {showAllPlantsComparison && (
                  <div className="breakdown-section">
                    <h3>Plant Type Comparison</h3>
                    <div className="ranked-cards">
                      {rankedAllScores.map((s, idx) => (
                        <div
                          key={s.plant_type}
                          className={`plant-card ${s.excluded ? 'plant-card-excluded' : ''}`}
                        >
                          <div className="score-headline">
                            <span>
                              #{idx + 1} {formatPlantLabel(s.plant_type)}
                            </span>
                            <strong className={s.excluded ? 'badge-excluded' : 'badge-score'}>
                              {s.excluded ? 'EXCLUDED (0)' : `${s.score} / 100`}
                            </strong>
                          </div>
                          {s.excluded ? (
                            <p className="exclusion-inline">{s.exclusion_reason}</p>
                          ) : (
                            <ScoreBreakdownList
                              scoreBreakdown={s.score_breakdown}
                              unavailableSet={unavailableSet}
                            />
                          )}
                        </div>
                      ))}
                    </div>

                    <SiteParametersList
                      parameters={locationDetails.parameters}
                      unavailableSet={unavailableSet}
                    />
                  </div>
                )}
              </>
            )}
          </aside>
        )}
      </main>
    </div>
  );
}
