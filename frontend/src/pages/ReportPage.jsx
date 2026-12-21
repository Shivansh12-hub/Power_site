import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  fetchCellScores,
  fetchNearbyHistoricalPlants,
  locateCell,
} from '../api';
import {
  DISPLAY_PARAMETER_KEYS,
  PARAMETER_METADATA,
  PLANT_ORDER,
  PLANT_THEME,
  formatParamValue,
} from '../utils/spatialUtils';

const VALID_TYPES = new Set(PLANT_ORDER);

function formatCapacity(mw) {
  if (!Number.isFinite(mw)) return '—';
  return mw.toLocaleString('en-IN', {
    maximumFractionDigits: mw < 10 ? 2 : 1,
  });
}

function formatDurationSeconds(ms) {
  if (!Number.isFinite(ms)) return null;
  return `${(ms / 1000).toFixed(1)}s`;
}

function sortScoresRanked(scores) {
  return [...(scores || [])].sort((a, b) => {
    if (a.excluded !== b.excluded) return a.excluded ? 1 : -1;
    return b.score - a.score;
  });
}

export default function ReportPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const statePayload = location.state?.locationDetails || null;
  const stateMode = location.state?.fromMode || null;
  const stateCellId = location.state?.cellId ?? null;

  const rawType = (searchParams.get('type') || location.state?.plantType || 'solar').toLowerCase();
  const activePlantType = VALID_TYPES.has(rawType) ? rawType : 'solar';
  const queryCellId = searchParams.get('cell_id') || (stateCellId !== null ? String(stateCellId) : '');
  const queryMode = searchParams.get('mode') || stateMode || (queryCellId ? 'plant' : 'location');

  const [details, setDetails] = useState(statePayload);
  const [loadingReport, setLoadingReport] = useState(!statePayload && Boolean(queryCellId));
  const [reportError, setReportError] = useState(null);

  const [nearbyPlants, setNearbyPlants] = useState([]);
  const [loadingNearby, setLoadingNearby] = useState(false);
  const [nearbyError, setNearbyError] = useState(null);

  // Sync details if navigating here with fresh location.state
  useEffect(() => {
    if (statePayload) {
      setDetails(statePayload);
      setLoadingReport(false);
      setReportError(null);
    }
  }, [statePayload]);

  // If a seeded-cell report URL is reloaded directly without router state, re-fetch from API
  useEffect(() => {
    if (statePayload || !queryCellId || !/^\d+$/.test(queryCellId)) {
      if (!statePayload && !queryCellId) {
        setLoadingReport(false);
      }
      return;
    }

    let cancelled = false;
    async function hydrateSeededCell() {
      setLoadingReport(true);
      setReportError(null);
      try {
        const cellData = await fetchCellScores(Number(queryCellId));
        const located = await locateCell(cellData.lat, cellData.lon).catch(() => null);
        if (cancelled) return;
        const cellParams =
          located?.found && located.cell?.id === Number(queryCellId)
            ? located.cell.cell_parameters
            : null;
        setDetails({
          sourceType: 'seeded',
          cellId: cellData.cell_id,
          title: cellData.region_name || `Cell #${cellData.cell_id}`,
          lat: cellData.lat,
          lon: cellData.lon,
          scores: cellData.scores || [],
          parameters: cellParams,
          unavailableParameters: [],
          timing: null,
          fromSessionCache: false,
        });
      } catch (err) {
        if (!cancelled) {
          setReportError(err.message || 'Failed to load seeded cell report.');
        }
      } finally {
        if (!cancelled) {
          setLoadingReport(false);
        }
      }
    }

    hydrateSeededCell();
    return () => {
      cancelled = true;
    };
  }, [statePayload, queryCellId]);

  // Fetch nearest comparable real plants of the active type
  useEffect(() => {
    if (!details || !Number.isFinite(details.lat) || !Number.isFinite(details.lon)) {
      setNearbyPlants([]);
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function loadNearby() {
      setLoadingNearby(true);
      setNearbyError(null);
      try {
        const data = await fetchNearbyHistoricalPlants({
          lat: details.lat,
          lon: details.lon,
          type: activePlantType,
          limit: 5,
          signal: controller.signal,
        });
        if (!active) return;
        setNearbyPlants(data.plants || []);
      } catch (err) {
        if (err?.name === 'AbortError' || !active) return;
        setNearbyPlants([]);
        setNearbyError(err.message || 'Failed to load comparable real plants.');
      } finally {
        if (active) setLoadingNearby(false);
      }
    }

    loadNearby();
    return () => {
      active = false;
      controller.abort();
    };
  }, [details, activePlantType]);

  const unavailableSet = useMemo(
    () => new Set(details?.unavailableParameters || []),
    [details]
  );

  const rankedScores = useMemo(() => sortScoresRanked(details?.scores || []), [details]);
  const activeScore = useMemo(
    () => (details?.scores || []).find((s) => s.plant_type === activePlantType) || null,
    [details, activePlantType]
  );

  const plantTheme = PLANT_THEME[activePlantType];
  const backToExploreUrl = `/explore?mode=${queryMode === 'location' ? 'location' : 'plant'}`;

  const handleSwitchPlantType = (nextType) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('type', nextType);
    setSearchParams(nextParams, { replace: true, state: location.state });
  };

  if (loadingReport) {
    return (
      <div className="page-shell">
        <main className="page-container">
          <div className="report-state-card">
            <p className="muted">Loading full site report...</p>
          </div>
        </main>
      </div>
    );
  }

  if (reportError || !details) {
    return (
      <div className="page-shell">
        <main className="page-container">
          <div className="report-state-card">
            <h1 className="report-missing-title">Site report unavailable</h1>
            <p className="muted">
              {reportError ||
                'Live point reports use session data passed from Explore. Select a seeded grid cell or analyze a point in Explore to generate a full site report.'}
            </p>
            <div style={{ marginTop: '16px' }}>
              <Link to={backToExploreUrl} className="cta-btn cta-btn-obsidian">
                ← Back to Explore
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const breakdownEntries = Object.entries(activeScore?.score_breakdown || {});

  return (
    <div className="page-shell">
      <main className="page-container report-container">
        {/* Report Breadcrumb + Header */}
        <div className="report-topbar">
          <Link to={backToExploreUrl} className="report-back-link">
            ← Back to Explore
          </Link>
          <span className="report-source-pill">
            {details.sourceType === 'live'
              ? 'Mode 1 · Live Point Analysis'
              : 'Mode 2 · Seeded Reference Cell'}
          </span>
        </div>

        <section className={`report-hero ${activePlantType}`}>
          <div className="report-hero-main">
            <div className="eyebrow-pill">
              <span
                className="eyebrow-dot"
                style={{ background: plantTheme.accent }}
                aria-hidden="true"
              />
              <span>Full Siting Report · {plantTheme.label}</span>
            </div>

            <h1 className="report-title">{details.title}</h1>
            <p className="report-coords">
              {Number(details.lat).toFixed(4)}°N, {Number(details.lon).toFixed(4)}°E · ~50 km × 50
              km analysis area
            </p>

            {details.timing && (
              <p className="report-timing-line">
                {details.fromSessionCache
                  ? `Loaded from session cache (live computation took ${formatDurationSeconds(
                      details.timing.total_ms
                    )})`
                  : `Live satellite & GIS analysis completed in ${formatDurationSeconds(
                      details.timing.total_ms
                    )}`}
              </p>
            )}
          </div>

          <div
            className={`report-score-card ${activeScore?.excluded ? 'excluded' : activePlantType}`}
          >
            <span className="report-score-label">{plantTheme.label} Suitability Score</span>
            <strong className="report-score-number">
              {activeScore?.excluded ? (
                'EXCLUDED'
              ) : (
                <>
                  {activeScore ? activeScore.score : '—'}
                  <span className="report-score-denom"> / 100</span>
                </>
              )}
            </strong>
            {activeScore?.excluded && (
              <span className="report-score-sub">Hard safety constraint triggered</span>
            )}
          </div>
        </section>

        {/* Switch Plant Type for Same Site */}
        <section className="report-switcher" aria-label="Switch technology report for this location">
          {rankedScores.map((row) => {
            const theme = PLANT_THEME[row.plant_type];
            const isActive = row.plant_type === activePlantType;
            return (
              <button
                key={row.plant_type}
                type="button"
                className={`report-switch-chip ${row.plant_type} ${isActive ? 'active' : ''}`}
                onClick={() => handleSwitchPlantType(row.plant_type)}
              >
                <span className="plant-summary-chip-name">
                  <span
                    className="plant-summary-dot"
                    style={{ background: row.excluded ? '#9B3A2C' : theme?.accent }}
                    aria-hidden="true"
                  />
                  {theme?.label || row.plant_type}
                </span>
                <span className={`plant-summary-val ${row.excluded ? 'excluded' : ''}`}>
                  {row.excluded ? 'Excluded' : `${row.score}`}
                </span>
              </button>
            );
          })}
        </section>

        {/* Main 2-Column Content: Score Breakdown + Site Parameters */}
        <div className="report-grid-two">
          <section className="report-card" aria-label="Score breakdown">
            <div className="panel-section-head">
              <h2 className="section-heading" style={{ fontSize: '1.35rem' }}>
                {plantTheme.label} Score Breakdown
              </h2>
              <span className="panel-section-meta">Weighted points (0–100)</span>
            </div>

            {activeScore?.excluded ? (
              <div className="exclusion-box report-exclusion-box">
                <strong>Exclusion Reason:</strong>
                <p>{activeScore.exclusion_reason}</p>
              </div>
            ) : breakdownEntries.length === 0 ? (
              <p className="muted">No factor breakdown available for this technology.</p>
            ) : (
              <ul className="breakdown-list report-breakdown-list">
                {breakdownEntries.map(([param, points]) => {
                  const meta = PARAMETER_METADATA[param];
                  const isUnavailable = unavailableSet.has(param);
                  return (
                    <li key={param}>
                      <div className="param-label-col">
                        <span className="param-name">{meta?.label || param}</span>
                        {meta?.sourceName && (
                          <Link
                            to={meta.aboutAnchor ? `/about${meta.aboutAnchor}` : '/about'}
                            className={`param-source-link ${activePlantType}`}
                          >
                            {meta.sourceName} ↗
                          </Link>
                        )}
                      </div>
                      {isUnavailable ? (
                        <span className="param-points param-unavailable">
                          data unavailable for this location
                        </span>
                      ) : (
                        <span className="param-points report-points-lg">{points} pts</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="report-card" aria-label="Site parameters">
            <div className="panel-section-head">
              <h2 className="section-heading" style={{ fontSize: '1.35rem' }}>
                Site Parameters
              </h2>
              <span className="panel-section-meta">All 13 spatial inputs</span>
            </div>

            {!details.parameters ? (
              <p className="muted">Detailed parameter snapshot unavailable for this record.</p>
            ) : (
              <ul className="breakdown-list report-params-list">
                {DISPLAY_PARAMETER_KEYS.map((key) => {
                  const meta = PARAMETER_METADATA[key];
                  const isUnavailable = unavailableSet.has(key);
                  const formatted = formatParamValue(key, details.parameters[key]);
                  return (
                    <li key={key}>
                      <div className="param-label-col">
                        <span className="param-name">{meta?.label || key}</span>
                        {meta?.sourceName && (
                          <Link
                            to={meta.aboutAnchor ? `/about${meta.aboutAnchor}` : '/about'}
                            className="param-source-link"
                          >
                            {meta.sourceName} ↗
                          </Link>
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
            )}
          </section>
        </div>

        {/* Expanded About [Plant Type] */}
        <section
          className={`report-about-plant ${activePlantType}`}
          aria-label={`About ${plantTheme.label}`}
        >
          <div className="about-plant-head" style={{ marginBottom: '16px' }}>
            <span
              className="score-hero-dot"
              style={{ background: plantTheme.accent }}
              aria-hidden="true"
            />
            <h2 className="section-heading" style={{ fontSize: '1.45rem' }}>
              About {plantTheme.label} Siting
            </h2>
          </div>

          <div className="report-about-grid">
            <div className="report-about-box adv">
              <h3>Advantages</h3>
              <p>{plantTheme.advantages}</p>
            </div>
            <div className="report-about-box dis">
              <h3>Disadvantages</h3>
              <p>{plantTheme.disadvantages}</p>
            </div>
            <div className="report-about-box data">
              <h3>Why Real Data Matters</h3>
              <p>{plantTheme.whyRealDataMatters}</p>
            </div>
          </div>
        </section>

        {/* Comparable Real Plants */}
        <section className="report-card" aria-label="Comparable real plants">
          <div className="panel-section-head">
            <div>
              <h2 className="section-heading" style={{ fontSize: '1.4rem' }}>
                Comparable Real Plants ({plantTheme.label})
              </h2>
              <p className="report-comparable-note">
                Nearest operational Indian {plantTheme.label.toLowerCase()} plants from the WRI
                Global Power Plant Database by WGS84 geodesic distance. Shown purely as regional
                context—not a claim that this site matches them directly.
              </p>
            </div>
            <Link to="/plants" className="section-link" style={{ flexShrink: 0 }}>
              Browse all 1,201 plants →
            </Link>
          </div>

          {loadingNearby && <p className="muted">Finding nearest real {plantTheme.label} plants...</p>}

          {!loadingNearby && nearbyError && (
            <div className="exclusion-box" role="alert">
              <p style={{ margin: 0 }}>{nearbyError}</p>
            </div>
          )}

          {!loadingNearby && !nearbyError && nearbyPlants.length === 0 && (
            <p className="muted">No real {plantTheme.label} plants found in the database.</p>
          )}

          {!loadingNearby && !nearbyError && nearbyPlants.length > 0 && (
            <div className="plants-table-scroll">
              <table className="plants-table report-comparable-table">
                <thead>
                  <tr>
                    <th>Plant Name</th>
                    <th className="num-col">Capacity (MW)</th>
                    <th className="num-col">Distance (km)</th>
                    <th className="num-col">Commissioned</th>
                    <th className="num-col hide-mobile">Coordinates</th>
                  </tr>
                </thead>
                <tbody>
                  {nearbyPlants.map((plant) => (
                    <tr key={plant.id}>
                      <td className="plant-name-cell">
                        <span className="comparable-name-wrap">
                          <span
                            className="plant-type-dot"
                            style={{ background: plantTheme.accent }}
                            aria-hidden="true"
                          />
                          {plant.name}
                        </span>
                      </td>
                      <td className="num-col mono-cell">{formatCapacity(plant.capacity_mw)}</td>
                      <td className="num-col mono-cell">
                        {Number(plant.distance_km).toLocaleString('en-IN', {
                          maximumFractionDigits: 2,
                        })}{' '}
                        km
                      </td>
                      <td className="num-col mono-cell">
                        {plant.commissioning_year ?? '—'}
                      </td>
                      <td className="num-col mono-cell coords-cell hide-mobile">
                        {Number(plant.lat).toFixed(3)}°N, {Number(plant.lon).toFixed(3)}°E
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span className="footer-label">PowerSite — Full Siting Report</span>
          <span
            className="footer-sources"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.74rem',
              color: 'var(--chrome-muted)',
            }}
          >
            PostGIS SRID 4326 · WRI Global Power Plant Database
          </span>
        </div>
      </footer>
    </div>
  );
}
