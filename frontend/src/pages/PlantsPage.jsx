import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchHistoricalPlants } from '../api';
import { PLANT_ORDER, PLANT_THEME } from '../utils/spatialUtils';

const PAGE_SIZE = 50;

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

export default function PlantsPage() {
  const [selectedType, setSelectedType] = useState('all');
  const [sortBy, setSortBy] = useState('capacity_mw');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(0);

  const [plants, setPlants] = useState([]);
  const [total, setTotal] = useState(0);
  const [countsByType, setCountsByType] = useState({
    all: 0,
    solar: 0,
    wind: 0,
    hydro: 0,
    nuclear: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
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
        setError(err.message || 'Failed to load real power plants.');
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedType, sortBy, sortOrder, page]);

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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const startIdx = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const endIdx = Math.min(total, (page + 1) * PAGE_SIZE);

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
            Browse the <code>{countsByType.all ? countsByType.all.toLocaleString('en-IN') : '1,201'}</code>{' '}
            real Solar, Wind, Hydro, and Nuclear plants in India used to calibrate and validate
            PowerSite&rsquo;s scoring engine. Filter by technology, sort by capacity, commissioning
            year, or name, or{' '}
            <Link to="/explore?mode=location" className="inline-editorial-link">
              inspect any coordinate on the map
            </Link>
            .
          </p>
        </section>

        <section className="plants-toolbar-card" aria-label="Filter and sort real power plants">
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
        </section>

        {error && (
          <div className="error-banner plants-error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        <section className="plants-table-card" aria-label="Power plants directory">
          <div className="plants-table-meta">
            <span>
              {loading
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
                {loading && plants.length === 0 && (
                  <tr>
                    <td colSpan={5} className="plants-table-empty">
                      Loading historical plants from PostGIS...
                    </td>
                  </tr>
                )}
                {!loading && plants.length === 0 && (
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
              disabled={page <= 0 || loading}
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
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next →
            </button>
          </div>
        </section>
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
