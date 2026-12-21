import { Link } from 'react-router-dom';
import { PLANT_ORDER, PLANT_THEME } from '../utils/spatialUtils';

const STATS = [
  { value: '1,201', label: 'WRI Indian plants calibrated' },
  { value: '34', label: 'Reference 50 km grid cells' },
  { value: '13', label: 'Geospatial & env parameters' },
  { value: '4', label: 'Generation technologies' },
  { value: '97.4%', label: 'Eligibility accuracy across India', highlight: true },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    text: 'Choose a mode: inspect a point or filter by plant type',
  },
  {
    step: '02',
    text: 'Review 0–100 scored cells and hard safety exclusions',
  },
  {
    step: '03',
    text: 'Audit exact parameter contributions and dataset origins',
  },
];

const STRENGTH_CARDS = [
  {
    title: 'Transparent 0–100 scoring',
    description:
      'Every candidate cell exposes its exact weighted breakdown—no black-box composite index—with direct links to underlying datasets.',
  },
  {
    title: 'Hard safety exclusions',
    description:
      'BIS Seismic Zones IV–V, high population density corridors, insufficient cooling water, and restricted land cover automatically flag unsuitable cells.',
  },
  {
    title: 'Live India point scoring',
    description:
      'Inspect any coordinate or Nominatim place query within a ~50 km × 50 km analysis box, comparing 10 km local vs 50 km regional population.',
  },
  {
    title: 'Calibrated against real plants',
    description:
      'Blindly validated against 1,201 operational Indian power plants in the WRI Global Power Plant Database with 97.4% eligibility accuracy.',
  },
];

const TRUST_SOURCES = [
  'Global Solar Atlas',
  'NASA POWER',
  'SRTM v4.1',
  'ESA WorldCover',
  'WorldPop',
  'GeoNames',
  'BIS IS 1893',
  'Natural Earth',
  'OpenStreetMap',
  'WRI GPPD',
];

function PlantIcon({ type }) {
  if (type === 'solar') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1l2.1-2.1M17 7l2.1-2.1" />
      </svg>
    );
  }
  if (type === 'wind') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 12V3M12 12l7 4M12 12l-7 4" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
        <path d="M4 20h16" />
      </svg>
    );
  }
  if (type === 'hydro') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 8c3-2 6 2 9 0s6 2 9 0" />
        <path d="M3 13c3-2 6 2 9 0s6 2 9 0" />
        <path d="M3 18c3-2 6 2 9 0s6 2 9 0" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(30 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-30 12 12)" />
    </svg>
  );
}

export default function HomePage() {
  return (
    <div className="page-shell">
      <main className="page-container">
        {/* Hero with subtle cartographic topographic contour overlay */}
        <section className="hero-card">
          <svg
            className="hero-topo-svg"
            viewBox="0 0 540 420"
            fill="none"
            preserveAspectRatio="xMaxYMid slice"
            aria-hidden="true"
          >
            <path d="M560 40C470 55 410 110 380 175C350 240 285 280 205 290C125 300 75 360 55 430" stroke="#C4B69F" strokeWidth="1.2" />
            <path d="M560 95C485 110 435 155 408 212C380 268 320 308 245 318C170 328 125 378 105 430" stroke="#C4B69F" strokeWidth="1.1" />
            <path d="M560 150C500 165 460 202 436 248C412 294 358 332 292 342C225 352 182 392 162 430" stroke="#C4B69F" strokeWidth="1" strokeDasharray="4 4" />
            <path d="M560 210C515 224 484 252 465 290C445 328 400 360 342 368C285 376 248 402 232 430" stroke="#C4B69F" strokeWidth="1" />
            <circle cx="408" cy="212" r="4" fill="#C88719" />
            <circle cx="408" cy="212" r="14" stroke="#C88719" strokeWidth="1" strokeDasharray="3 3" />
          </svg>

          <div className="hero-copy">
            <div className="eyebrow-pill">
              <span className="eyebrow-dot" aria-hidden="true" />
              <span>50 km × 50 km PostGIS Grid · SRID 4326</span>
            </div>

            <h1 className="hero-title">PowerSite</h1>

            <p className="hero-tagline">
              Data-driven power plant siting for the Indian subcontinent
            </p>

            <p className="hero-lead">
              Screen utility-scale Solar, Wind, Hydro, and Nuclear sites across India using 13
              geospatial and environmental parameters—from solar irradiance and 90 m terrain slope
              to freshwater access, transmission proximity, and BIS seismic zones.
            </p>
          </div>

          <div className="cta-grid">
            <div className="cta-card">
              <div>
                <div className="cta-card-head">
                  <span className="cta-icon-box" aria-hidden="true">
                    {/* Geospatial Survey Reticle icon */}
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="8" />
                      <circle cx="12" cy="12" r="3" />
                      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                    </svg>
                  </span>
                  <span className="mode-chip">Mode 1 · Point Audit</span>
                </div>
                <h2>I have a location</h2>
                <p>
                  Click any point on the map or search a district to evaluate Solar, Wind, Hydro,
                  and Nuclear suitability side by side for that 50 km cell.
                </p>
              </div>
              <div>
                <Link to="/explore?mode=location" className="cta-btn cta-btn-obsidian">
                  <span>Inspect a Location</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </Link>
              </div>
            </div>

            <div className="cta-card">
              <div>
                <div className="cta-card-head">
                  <span className="cta-icon-box cta-icon-box-hydro" aria-hidden="true">
                    {/* Geospatial 50 km Grid Bounding Box & Contours icon */}
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 2" />
                      <path d="M7 15c2-3 4-4 6-2s3 1 4-2" />
                      <circle cx="9" cy="9" r="1.5" fill="#1D6B6E" stroke="none" />
                      <circle cx="15" cy="14" r="1.5" fill="#1D6B6E" stroke="none" />
                    </svg>
                  </span>
                  <span className="mode-chip mode-chip-hydro">Mode 2 · Corridor Filter</span>
                </div>
                <h2>I want to build a specific plant type</h2>
                <p>
                  Filter and rank candidate 50 km regions across India for Solar, Wind, Hydro, or
                  Nuclear with Top 10 corridors and hard exclusions highlighted.
                </p>
              </div>
              <div>
                <Link to="/explore?mode=plant" className="cta-btn cta-btn-hydro">
                  <span>Filter by Plant Type</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Calibration Stat Strip */}
        <section className="stat-strip" aria-label="Project calibration metrics">
          {STATS.map((item) => (
            <div key={item.label} className="stat-item">
              <span className={`stat-value ${item.highlight ? 'stat-value-highlight' : ''}`}>
                {item.value}
              </span>
              <span className="stat-label">{item.label}</span>
            </div>
          ))}
        </section>

        {/* 4-Color Plant-Type Legend Strip */}
        <section aria-label="Plant type siting models">
          <div className="section-header-row">
            <h2 className="section-heading">Technology-Specific Siting Models</h2>
            <Link to="/about#methodology" className="section-link">
              Inspect scoring weights →
            </Link>
          </div>
          <div className="plant-strip-grid">
            {PLANT_ORDER.map((type) => {
              const info = PLANT_THEME[type];
              return (
                <Link
                  key={type}
                  to={`/explore?mode=plant`}
                  className="plant-strip-card"
                  data-plant={type}
                >
                  <div className="plant-strip-head">
                    <span className={`plant-icon-badge ${type}`}>
                      <PlantIcon type={type} />
                    </span>
                    <span className={`plant-strip-title ${type}`}>{info.label}</span>
                  </div>
                  <p>{info.summary}</p>
                </Link>
              );
            })}
          </div>
        </section>

        {/* The Problem + How It Works + Why PowerSite Strength Cards */}
        <section className="story-grid" aria-label="Why PowerSite">
          <div className="challenge-card">
            <span className="challenge-kicker">The Siting Challenge</span>
            <h2>Why early-stage power siting needs multi-factor auditability</h2>
            <p>
              Siting utility-scale power plants across India requires balancing solar and wind
              potential, terrain slope, freshwater or coastal cooling access, high-voltage grid
              proximity, population buffers, and seismic hazard across vast geographic regions.
            </p>
            <div className="steps-inline">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div key={item.step} className="step-inline-row">
                  <span className="step-badge">{item.step}</span>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="strength-grid">
            {STRENGTH_CARDS.map((card) => (
              <div key={card.title} className="strength-card">
                <h3>{card.title}</h3>
                <p>{card.description}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Dark Data-Sources Trust Strip */}
      <footer className="site-footer">
        <div className="site-footer-inner">
          <span className="footer-label">Verified Geospatial Sources</span>
          <div className="footer-sources">
            {TRUST_SOURCES.map((source, idx) => (
              <span key={source}>
                {source}
                {idx < TRUST_SOURCES.length - 1 && (
                  <span className="footer-sep" aria-hidden="true">
                    {' '}
                    ·
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
