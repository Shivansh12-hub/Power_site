import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import { fetchHistoricalPlants } from '../api';
import { PLANT_ORDER, PLANT_THEME } from '../utils/spatialUtils';

const PAGE_SIZE = 50;
const INDIA_CENTER = [22.5, 79.0];
const DEFAULT_ZOOM = 5;

const FILTER_TABS = [
  { value: 'all', label: 'All' },
  ...PLANT_ORDER.map((key) => ({ value: key, label: PLANT_THEME[key].label })),
];

const SORT_OPTIONS = [
  { value: 'capacity_mw', label: 'Capacity (MW)', defaultOrder: 'desc' },
  { value: 'commissioning_year', label: 'Commissioning Year', defaultOrder: 'desc' },
  { value: 'name', label: 'Plant Name', defaultOrder: 'asc' },
];

function formatCapacity(mw) {
  if (!Number.isFinite(mw)) return '—';
  return mw.toLocaleString('en-IN', {
    maximumFractionDigits: mw < 10 ? 2 : 1,
  });
}

function createPlantIcon(plantType, isSelected) {
  const theme = PLANT_THEME[plantType] || { accent: '#5A554A', deep: '#1E1D19' };
  const size = isSelected ? 18 : 12;
  const ring = isSelected ? `box-shadow: 0 0 0 4px rgba(30, 29, 25, 0.28);` : '';

  return L.divIcon({
    className: 'plant-marker-icon-wrapper',
    html: `<span class="plant-marker-dot" style="width:${size}px;height:${size}px;background:${theme.accent};border-color:${isSelected ? '#1E1D19' : '#FAF7F1'};${ring}"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function createClusterIcon(cluster, selectedType) {
  const count = cluster.getChildCount();
  const size = count >= 100 ? 44 : count >= 20 ? 38 : 32;
  const theme = selectedType !== 'all' ? PLANT_THEME[selectedType] : null;
  const bg = theme ? theme.accent : '#23211C';
  const border = theme ? '#FAF7F1' : '#C88719';
  const color = '#FAF7F1';

  return L.divIcon({
    className: 'plant-cluster-icon-wrapper',
    html: `<div class="plant-cluster-badge" style="width:${size}px;height:${size}px;background:${bg};border-color:${border};color:${color};">${count}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function PlantMapSizeSync({ active }) {
  const map = useMap();

  useEffect(() => {
    if (!active) return;
    const sync = () => map.invalidateSize({ pan: false });
    const rafId = requestAnimationFrame(sync);
    const timeoutId = setTimeout(sync, 120);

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
  }, [map, active]);

  return null;
}

function PlantClusterLayer({ plants, selectedType, selectedPlantId, onSelectPlant }) {
  const map = useMap();
  const onSelectRef = useRef(onSelectPlant);
  const clusterGroupRef = useRef(null);
  const markerMapRef = useRef(new Map());
  const prevSelectedIdRef = useRef(null);

  useEffect(() => {
    onSelectRef.current = onSelectPlant;
  }, [onSelectPlant]);

  useEffect(() => {
    const group = new MarkerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 48,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      spiderfyOnMaxZoom: true,
      iconCreateFunction: (cluster) => createClusterIcon(cluster, selectedType),
    });

    const markers = [];
    const nextMarkerMap = new Map();

    for (const plant of plants) {
      const lat = Number(plant.lat);
      const lon = Number(plant.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const marker = L.marker([lat, lon], {
        icon: createPlantIcon(plant.plant_type, false),
        title: `${plant.name} (${PLANT_THEME[plant.plant_type]?.label || plant.plant_type})`,
      });

      marker.bindTooltip(
        `${plant.name} · ${formatCapacity(plant.capacity_mw)} MW`,
        { direction: 'top', offset: [0, -8] }
      );

      marker.on('click', () => {
        onSelectRef.current?.(plant);
      });

      markers.push(marker);
      nextMarkerMap.set(plant.id, { marker, plantType: plant.plant_type });
    }

    group.addLayers(markers);
    map.addLayer(group);
    clusterGroupRef.current = group;
    markerMapRef.current = nextMarkerMap;
    prevSelectedIdRef.current = null;

    return () => {
      map.removeLayer(group);
      clusterGroupRef.current = null;
      markerMapRef.current = new Map();
      prevSelectedIdRef.current = null;
    };
  }, [map, plants, selectedType]);

  // Update only the previously/newly selected marker icons so selection never rebuilds all clusters
  useEffect(() => {
    const prevId = prevSelectedIdRef.current;
    if (prevId !== null && markerMapRef.current.has(prevId)) {
      const prevEntry = markerMapRef.current.get(prevId);
      prevEntry.marker.setIcon(createPlantIcon(prevEntry.plantType, false));
      prevEntry.marker.setZIndexOffset(0);
    }

    if (selectedPlantId !== null && markerMapRef.current.has(selectedPlantId)) {
      const nextEntry = markerMapRef.current.get(selectedPlantId);
      nextEntry.marker.setIcon(createPlantIcon(nextEntry.plantType, true));
      nextEntry.marker.setZIndexOffset(500);
    }

    prevSelectedIdRef.current = selectedPlantId;
  }, [selectedPlantId, plants, selectedType]);

  return null;
}

export default function PlantsPage() {
  const [viewMode, setViewMode] = useState('list');
  const [selectedType, setSelectedType] = useState('all');
  const [sortBy, setSortBy] = useState('capacity_mw');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(0);

  // List view state
  const [plants, setPlants] = useState([]);
  const [total, setTotal] = useState(0);
  const [countsByType, setCountsByType] = useState({
    all: 0,
    solar: 0,
    wind: 0,
    hydro: 0,
    nuclear: 0,
  });
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState(null);

  // Map view state
  const [mapPlants, setMapPlants] = useState([]);
  const [loadingMap, setLoadingMap] = useState(false);
  const [mapError, setMapError] = useState(null);
  const [selectedPlant, setSelectedPlant] = useState(null);

  // Fetch paginated rows for List view
  useEffect(() => {
    if (viewMode !== 'list') return;
    const controller = new AbortController();
    let active = true;

    async function loadList() {
      setLoadingList(true);
      setListError(null);
      try {
        const data = await fetchHistoricalPlants({
          type: selectedType === 'all' ? '' : selectedType,
          sort: sortBy,
          order: sortOrder,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
          signal: controller.signal,
        });
        if (!active) return;
        setPlants(data.plants || []);
        setTotal(Number(data.total || 0));
        if (data.counts_by_type) {
          setCountsByType(data.counts_by_type);
        }
      } catch (err) {
        if (err?.name === 'AbortError' || !active) return;
        setListError(err.message || 'Failed to load real power plants.');
      } finally {
        if (active) setLoadingList(false);
      }
    }

    loadList();
    return () => {
      active = false;
      controller.abort();
    };
  }, [viewMode, selectedType, sortBy, sortOrder, page]);

  // Fetch all matching plants for Map view (for_map=true)
  useEffect(() => {
    if (viewMode !== 'map') return;
    const controller = new AbortController();
    let active = true;

    async function loadMap() {
      setLoadingMap(true);
      setMapError(null);
      try {
        const data = await fetchHistoricalPlants({
          type: selectedType === 'all' ? '' : selectedType,
          forMap: true,
          signal: controller.signal,
        });
        if (!active) return;
        setMapPlants(data.plants || []);
        if (data.counts_by_type) {
          setCountsByType(data.counts_by_type);
        }
      } catch (err) {
        if (err?.name === 'AbortError' || !active) return;
        setMapError(err.message || 'Failed to load real plants for map.');
      } finally {
        if (active) setLoadingMap(false);
      }
    }

    loadMap();
    return () => {
      active = false;
      controller.abort();
    };
  }, [viewMode, selectedType]);

  // Close side panel if active type filter excludes the currently selected plant
  useEffect(() => {
    if (!selectedPlant) return;
    if (selectedType !== 'all' && selectedPlant.plant_type !== selectedType) {
      setSelectedPlant(null);
    }
  }, [selectedType, selectedPlant]);

  const handleSelectType = (nextType) => {
    if (nextType === selectedType) return;
    setSelectedType(nextType);
    setPage(0);
  };

  const handleSortChange = (nextSort) => {
    const option = SORT_OPTIONS.find((opt) => opt.value === nextSort);
    setSortBy(nextSort);
    setSortOrder(option?.defaultOrder || 'desc');
    setPage(0);
  };

  const handleHeaderSort = (column) => {
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      const option = SORT_OPTIONS.find((opt) => opt.value === column);
      setSortBy(column);
      setSortOrder(option?.defaultOrder || 'desc');
    }
    setPage(0);
  };

  const toggleSortOrder = () => {
    setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    setPage(0);
  };

  const analyzeTargetUrl = useMemo(() => {
    if (!selectedPlant) return '/explore?mode=location';
    const params = new URLSearchParams({
      mode: 'location',
      lat: String(Number(selectedPlant.lat).toFixed(6)),
      lon: String(Number(selectedPlant.lon).toFixed(6)),
      label: selectedPlant.name,
    });
    return `/explore?${params.toString()}`;
  }, [selectedPlant]);

  const selectedTheme = selectedPlant ? PLANT_THEME[selectedPlant.plant_type] : null;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const startIdx = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const endIdx = Math.min(total, (page + 1) * PAGE_SIZE);
  const activeError = viewMode === 'map' ? mapError : listError;

  return (
    <div className="page-shell">
      <main className="page-container">
        <section className="about-hero">
          <div className="eyebrow-pill">
            <span className="eyebrow-dot" aria-hidden="true" />
            <span>WRI Global Power Plant Database · Reference Set</span>
          </div>
          <h1>Real Indian Power Plants</h1>
          <p>
            Browse the{' '}
            <code>{countsByType.all ? countsByType.all.toLocaleString('en-IN') : '1,201'}</code>{' '}
            real Solar, Wind, Hydro, and Nuclear plants in India used to calibrate and validate
            PowerSite&rsquo;s scoring engine. Switch between the sortable list and the clustered
            map to inspect any plant or send its exact coordinates straight to{' '}
            <Link to="/explore?mode=location" className="inline-editorial-link">
              Mode 1 live scoring
            </Link>
            .
          </p>
        </section>

        <section className="plants-toolbar-card" aria-label="Filter and view real power plants">
          <div className="filter-pills" role="tablist" aria-label="Filter by plant type">
            {FILTER_TABS.map((tab) => {
              const isActive = selectedType === tab.value;
              const count = countsByType[tab.value] ?? null;
              const theme = tab.value === 'all' ? null : PLANT_THEME[tab.value];
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`filter-pill ${tab.value} ${isActive ? 'active' : ''}`}
                  onClick={() => handleSelectType(tab.value)}
                >
                  {theme && (
                    <span
                      className="filter-pill-dot"
                      style={{ background: theme.accent }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{tab.label}</span>
                  {count !== null && count > 0 && (
                    <span className="filter-pill-count">{count.toLocaleString('en-IN')}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="plants-right-controls">
            {viewMode === 'list' && (
              <div className="plants-sort-controls">
                <label htmlFor="plants-sort-select" className="plants-sort-label">
                  Sort by
                </label>
                <select
                  id="plants-sort-select"
                  className="plants-select"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value)}
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  id="plants-order-toggle"
                  className="plants-order-btn"
                  onClick={toggleSortOrder}
                  aria-label={`Toggle sort order, currently ${sortOrder === 'asc' ? 'ascending' : 'descending'}`}
                >
                  {sortOrder === 'asc' ? '↑ Asc' : '↓ Desc'}
                </button>
              </div>
            )}

            <div className="plants-view-toggle" role="tablist" aria-label="View mode">
              <button
                type="button"
                id="plants-view-list"
                role="tab"
                aria-selected={viewMode === 'list'}
                className={`plants-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => setViewMode('list')}
              >
                List
              </button>
              <button
                type="button"
                id="plants-view-map"
                role="tab"
                aria-selected={viewMode === 'map'}
                className={`plants-view-btn ${viewMode === 'map' ? 'active' : ''}`}
                onClick={() => setViewMode('map')}
              >
                Map
              </button>
            </div>
          </div>
        </section>

        {activeError && (
          <div className="error-banner plants-error-banner" role="alert">
            <span>{activeError}</span>
          </div>
        )}

        {viewMode === 'list' ? (
          <section className="plants-table-card" aria-label="Power plants directory">
            <div className="plants-table-meta">
              <span>
                {loadingList
                  ? 'Loading real plants...'
                  : total === 0
                    ? 'No plants match the current filter.'
                    : `Showing ${startIdx.toLocaleString('en-IN')}–${endIdx.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} plants`}
              </span>
              <span className="plants-page-indicator">
                Page {total === 0 ? 0 : page + 1} of {total === 0 ? 0 : totalPages}
              </span>
            </div>

            <div className="plants-table-scroll">
              <table className="plants-table">
                <thead>
                  <tr>
                    <th>
                      <button
                        type="button"
                        className={`th-sort-btn ${sortBy === 'name' ? 'active' : ''}`}
                        onClick={() => handleHeaderSort('name')}
                      >
                        Plant Name {sortBy === 'name' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th>Type</th>
                    <th className="num-col">
                      <button
                        type="button"
                        className={`th-sort-btn th-sort-right ${sortBy === 'capacity_mw' ? 'active' : ''}`}
                        onClick={() => handleHeaderSort('capacity_mw')}
                      >
                        Capacity (MW){' '}
                        {sortBy === 'capacity_mw' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="num-col">
                      <button
                        type="button"
                        className={`th-sort-btn th-sort-right ${sortBy === 'commissioning_year' ? 'active' : ''}`}
                        onClick={() => handleHeaderSort('commissioning_year')}
                      >
                        Commissioned{' '}
                        {sortBy === 'commissioning_year' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="num-col hide-mobile">Coordinates</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingList && plants.length === 0 && (
                    <tr>
                      <td colSpan={5} className="plants-table-empty">
                        Loading historical plants from PostGIS...
                      </td>
                    </tr>
                  )}
                  {!loadingList && plants.length === 0 && (
                    <tr>
                      <td colSpan={5} className="plants-table-empty">
                        No historical plants found.
                      </td>
                    </tr>
                  )}
                  {plants.map((plant) => {
                    const theme = PLANT_THEME[plant.plant_type];
                    return (
                      <tr key={plant.id}>
                        <td className="plant-name-cell">{plant.name}</td>
                        <td>
                          <span className={`plant-type-chip ${plant.plant_type}`}>
                            <span
                              className="plant-type-dot"
                              style={{ background: theme?.accent }}
                              aria-hidden="true"
                            />
                            {theme?.label || plant.plant_type}
                          </span>
                        </td>
                        <td className="num-col mono-cell">{formatCapacity(plant.capacity_mw)}</td>
                        <td className="num-col mono-cell">
                          {plant.commissioning_year ?? '—'}
                        </td>
                        <td className="num-col mono-cell coords-cell hide-mobile">
                          {Number(plant.lat).toFixed(3)}°N, {Number(plant.lon).toFixed(3)}°E
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="plants-pagination">
              <button
                type="button"
                id="plants-prev-btn"
                className="btn btn-secondary pagination-btn"
                disabled={page <= 0 || loadingList}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                ← Previous
              </button>
              <span className="pagination-status">
                Page {total === 0 ? 0 : page + 1} of {total === 0 ? 0 : totalPages}
              </span>
              <button
                type="button"
                id="plants-next-btn"
                className="btn btn-secondary pagination-btn"
                disabled={page + 1 >= totalPages || loadingList}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </button>
            </div>
          </section>
        ) : (
          <section className="plants-map-card" aria-label="Clustered map of real Indian power plants">
            <div className="plants-table-meta">
              <span>
                {loadingMap
                  ? 'Loading plant markers...'
                  : `Showing ${mapPlants.length.toLocaleString('en-IN')} ${
                      selectedType === 'all'
                        ? 'real Indian plants'
                        : `${PLANT_THEME[selectedType]?.label.toLowerCase()} plants`
                    } · click clusters to expand`}
              </span>
              <span className="plants-page-indicator">
                Click any plant marker to inspect &amp; score its site
              </span>
            </div>

            <div className="map-area plants-map-area">
              <MapContainer
                center={INDIA_CENTER}
                zoom={DEFAULT_ZOOM}
                className="leaflet-full"
                style={{ width: '100%', height: '100%', minHeight: '560px' }}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <PlantMapSizeSync active={viewMode === 'map'} />
                <PlantClusterLayer
                  plants={mapPlants}
                  selectedType={selectedType}
                  selectedPlantId={selectedPlant?.id ?? null}
                  onSelectPlant={setSelectedPlant}
                />
              </MapContainer>

              <div
                className="legend-card plants-map-legend"
                data-plant={selectedType === 'all' ? undefined : selectedType}
              >
                <div className="legend-head">
                  <div className="legend-title-wrap">
                    <span
                      className="legend-dot"
                      style={{
                        background:
                          selectedType === 'all'
                            ? '#23211C'
                            : PLANT_THEME[selectedType]?.accent,
                      }}
                      aria-hidden="true"
                    />
                    <span className="legend-title">Plant Types</span>
                  </div>
                  <span className="legend-cell-tag">Clustered</span>
                </div>
                {PLANT_ORDER.map((typeKey) => {
                  const theme = PLANT_THEME[typeKey];
                  const isDimmed = selectedType !== 'all' && selectedType !== typeKey;
                  return (
                    <div
                      key={typeKey}
                      className="legend-item"
                      style={{ opacity: isDimmed ? 0.42 : 1 }}
                    >
                      <span className="legend-item-left">
                        <span
                          className="swatch"
                          style={{ background: theme.accent }}
                          aria-hidden="true"
                        />
                        {theme.label}
                      </span>
                      <span className="legend-range">
                        {(countsByType[typeKey] || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  );
                })}
              </div>

              {selectedPlant && (
                <aside className="detail-panel plants-detail-panel" aria-label="Selected real plant details">
                  <div className="detail-panel-header">
                    <div className="detail-header">
                      <div>
                        <span className="detail-kicker">Operational Real Plant</span>
                        <h2>{selectedPlant.name}</h2>
                        <p className="coords">
                          {Number(selectedPlant.lat).toFixed(4)}°N,{' '}
                          {Number(selectedPlant.lon).toFixed(4)}°E
                        </p>
                      </div>
                      <button
                        type="button"
                        className="close-btn"
                        onClick={() => setSelectedPlant(null)}
                        aria-label="Close plant details"
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M18 6L6 18M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="detail-panel-body">
                    <div className="plants-detail-type-row">
                      <span className={`plant-type-chip ${selectedPlant.plant_type}`}>
                        <span
                          className="plant-type-dot"
                          style={{ background: selectedTheme?.accent }}
                          aria-hidden="true"
                        />
                        {selectedTheme?.label || selectedPlant.plant_type}
                      </span>
                    </div>

                    <ul className="breakdown-list">
                      <li>
                        <span className="param-name">Capacity</span>
                        <span className="param-points">
                          {formatCapacity(selectedPlant.capacity_mw)} MW
                        </span>
                      </li>
                      <li>
                        <span className="param-name">Commissioning Year</span>
                        <span className="param-points">
                          {selectedPlant.commissioning_year ?? '—'}
                        </span>
                      </li>
                      <li>
                        <span className="param-name">Latitude</span>
                        <span className="param-points">
                          {Number(selectedPlant.lat).toFixed(6)}°N
                        </span>
                      </li>
                      <li>
                        <span className="param-name">Longitude</span>
                        <span className="param-points">
                          {Number(selectedPlant.lon).toFixed(6)}°E
                        </span>
                      </li>
                    </ul>

                    <p className="confirm-footprint-note" style={{ margin: 0 }}>
                      Open this plant&rsquo;s exact coordinates in Mode 1 to confirm the ~50 km
                      analysis box and see how PowerSite scores a real, already-built site.
                    </p>

                    <Link
                      to={analyzeTargetUrl}
                      state={{
                        preselectLocation: {
                          lat: Number(selectedPlant.lat),
                          lon: Number(selectedPlant.lon),
                          name: selectedPlant.name,
                        },
                      }}
                      id="analyze-this-site-btn"
                      className="btn btn-primary plants-analyze-btn"
                    >
                      Analyze This Site →
                    </Link>
                  </div>
                </aside>
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span className="footer-label">PowerSite — Real Plant Reference Directory</span>
          <span
            className="footer-sources"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.74rem',
              color: 'var(--chrome-muted)',
            }}
          >
            WRI Global Power Plant Database · 1,201 Indian Plants
          </span>
        </div>
      </footer>
    </div>
  );
}
