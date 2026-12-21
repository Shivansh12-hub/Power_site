import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const SOURCE_CARDS = [
  {
    id: 'source-solar',
    accent: 'solar',
    params: 'solar_irradiance',
    unit: 'kWh/m²/day',
    dataset: 'Global Solar Atlas LTA API · World Bank / Solargis',
    url: 'https://globalsolaratlas.info',
    description:
      'Long-term annual average Global Horizontal Irradiance (annual GHI / 365) retrieved directly at the cell centroid for both seeded grid cells and live Mode 1 points.',
    caveat:
      'Represents a 250 m–1 km centroid lookup rather than a full 2,500 km² cell average.',
  },
  {
    id: 'source-wind',
    accent: 'wind',
    params: 'wind_speed',
    unit: 'm/s at 50 m',
    dataset: 'NASA POWER Climatology (WS50M) · Langley Research Center',
    url: 'https://power.larc.nasa.gov',
    description:
      'Annual average wind speed at 50 m hub height from NASA POWER climatology. Global Wind Atlas was skipped because it offers no unauthenticated lat/lon JSON point API.',
    caveat:
      'Coarse ~50 km grid at 50 m hub height under-represents localized coastal jets and narrow mountain passes (e.g., Idukki/Theni/Palakkad Gap).',
  },
  {
    id: 'source-elevation',
    accent: '',
    params: 'elevation & slope',
    unit: 'm & °',
    dataset: 'CGIAR-CSI SRTM v4.1 (90 m India GeoTIFF)',
    url: 'https://srtm.csi.cgiar.org',
    description:
      'Local merged 32-tile void-filled DEM sampled at canonicalized 6-decimal centroids; terrain slope computes max gradient across ±1 km N/S/E/W cardinal samples.',
    caveat:
      '90 m resolution smooths steep narrow Himalayan gorges by up to ~80 m / ~2° vs 30 m SRTM, while eliminating live OpenTopoData timeouts.',
  },
  {
    id: 'source-water',
    accent: 'hydro',
    params: 'water_distance_km & water_type',
    unit: 'km',
    dataset: 'Natural Earth 1:10m + OSM India Perennial Rivers',
    url: 'https://www.naturalearthdata.com',
    description:
      'Minimum WGS84 geodesic distance across a 7×7 (49-point) cell grid to Natural Earth coastlines/lakes plus 533 perennial OSM India river relations (ecthiender/rivers-of-india).',
    caveat:
      'OSM river relations omit some un-grouped hill streams/khads, and coastline pixels can override inland rivers when closer.',
  },
  {
    id: 'source-population',
    accent: '',
    params: 'population_density & local_10km',
    unit: 'people/km²',
    dataset: 'WorldPop 2020 India 1 km UN-Adjusted',
    url: 'https://www.worldpop.org',
    description:
      'Arithmetic mean across a 7×7 ~50 km grid (excluding -99999 nodata offshore pixels) drives Nuclear’s >150/km² gate; a centered ~10 km × 10 km mean is shown as context.',
    caveat:
      'A tighter 10 km Nuclear gate was tested and rejected after post-construction plant/colony disaggregation spikes (2,298–6,609/km²) pushed Kaiga above 150/km².',
  },
  {
    id: 'source-cities',
    accent: '',
    params: 'major_city_distance_km',
    unit: 'km (500k+ pop)',
    dataset: 'GeoNames cities15000 (102 Indian 500k+ cities)',
    url: 'https://www.geonames.org',
    description:
      'WGS84 ellipsoidal geodesic distance from cell centroid to the nearest Indian city with population ≥ 500,000 (excluding 6 intra-city PPLX neighborhood wards).',
    caveat:
      'GeoNames census vintages vary slightly (e.g., Jhansi sits under 500k in GeoNames; Visakhapatnam suburb Rasapudipalem carries metro pop).',
  },
  {
    id: 'source-seismic',
    accent: 'nuclear',
    params: 'seismic_zone',
    unit: 'Zones II–V',
    dataset: 'BIS IS 1893:2016 Shapefile · data.gov.in via BharAtlas',
    url: 'https://data.gov.in',
    description:
      'Official digitized Indian seismic hazard zone polygons (Zones II–V) queried via centroid point-in-polygon with geodesic nearest fallback.',
    caveat:
      'Cells (~50 km wide) straddling a zone boundary inherit the polygon containing their centroid.',
  },
  {
    id: 'source-landcover',
    accent: '',
    params: 'land_cover_type',
    unit: 'category',
    dataset: 'ESA WorldCover 2021 v200 (Local 40 m Mosaic)',
    url: 'https://esa-worldcover.org',
    description:
      'Modal land-cover class across a 7×7 (49-point) interior grid sampled from a local merged overview-1 mosaic of 67 India tiles (excluding offshore water pixels).',
    caveat:
      'Matches native 10 m cell modes across 32/34 seeded cells (94.1%) while removing remote COG latency.',
  },
  {
    id: 'source-grid',
    accent: '',
    params: 'grid_infra_distance_km',
    unit: 'km',
    dataset: 'Geofabrik OSM india-latest.osm.pbf (PostGIS)',
    url: 'https://www.openstreetmap.org',
    description:
      '63,250 indexed features (46,073 power=line ways with 94.32% parsed voltage_kv + 17,177 power=substation features). Uses 7×7 mean distance to ≥132 kV lines (≤25 km), else substations.',
    caveat:
      'Reflects physical corridor proximity rather than available MVA capacity; fallback substations lack uniform kV tagging.',
  },
  {
    id: 'source-borders',
    accent: '',
    params: 'border_distance_km',
    unit: 'km',
    dataset: 'Natural Earth 1:10m International Borders',
    url: 'https://www.naturalearthdata.com',
    description:
      'Exact WGS84 geodesic distance from the cell centroid to 27 Natural Earth international land boundary segments used in Nuclear strategic buffer scoring.',
    caveat:
      'Uses Natural Earth international linework rather than Survey of India cadastral demarcations.',
  },
];

const ADDITIONAL_SOURCES = [
  {
    name: 'OpenStreetMap Nominatim',
    detail: 'Forward place search & reverse geocoding for Mode 1 via rate-limited backend relay.',
  },
  {
    name: 'WRI Global Power Plant DB',
    detail: '1,201 real Indian Solar, Wind, Hydro & Nuclear plants used for blind calibration.',
  },
  {
    name: 'PostGIS & OSM India PBF',
    detail: 'SRID 4326 spatial indexing and local ≥132 kV transmission line extraction (ODbL).',
  },
  {
    name: 'Leaflet & OSM Tiles',
    detail: 'Interactive web mapping powered by Leaflet with OpenStreetMap contributor tiles.',
  },
];

const SCORING_METHODOLOGY = [
  {
    key: 'solar',
    plantType: 'Solar',
    exclusions: 'None (soft penalties apply for steep slope, urban/water cover, or forest)',
    weights: [
      { param: 'solar_irradiance', weight: '40%', pct: 40, detail: 'Linear: ≤ 3.5 kWh/m²/day (0 pts) to ≥ 6.5 (40 pts)' },
      { param: 'slope', weight: '20%', pct: 20, detail: 'Inverse (flatter preferred): ≤ 2° (20 pts) to ≥ 15° (0 pts)' },
      { param: 'grid_infra_distance_km', weight: '20%', pct: 20, detail: 'Inverse (closer preferred): ≤ 5 km (20 pts) to ≥ 100 km or null (0 pts)' },
      { param: 'land_cover_type', weight: '20%', pct: 20, detail: 'Barren/desert 1.00, scrub/grassland 0.80, cropland 0.70, forest 0.15, urban/water 0.00' },
    ],
  },
  {
    key: 'wind',
    plantType: 'Wind',
    exclusions: 'None (soft penalties apply for low wind, high alpine terrain, or urban/water cover)',
    weights: [
      { param: 'wind_speed', weight: '50%', pct: 50, detail: 'Linear: ≤ 4.0 m/s (0 pts) to ≥ 9.0 m/s (50 pts)' },
      { param: 'grid_infra_distance_km', weight: '20%', pct: 20, detail: 'Inverse (closer preferred): ≤ 5 km (20 pts) to ≥ 100 km or null (0 pts)' },
      { param: 'elevation', weight: '15%', pct: 15, detail: 'Piecewise ridgeline curve: 0 m (0.65) → 300–1,200 m (1.00) → ≥ 3,000 m (0.00)' },
      { param: 'land_cover_type', weight: '15%', pct: 15, detail: 'Barren/scrub 0.95, coastal/cropland 0.90, dry plateau 0.80, forest 0.20, urban/water 0.00' },
    ],
  },
  {
    key: 'hydro',
    plantType: 'Hydro',
    exclusions: "water_type !== 'freshwater' OR water_distance_km > 5 km (or missing)",
    weights: [
      { param: 'water_distance_km', weight: '35%', pct: 35, detail: 'Inverse (closer preferred): ≤ 0.5 km (35 pts) to 5.0 km (0 pts)' },
      { param: 'slope', weight: '35%', pct: 35, detail: 'Linear (steeper favored for hydraulic head): ≤ 2° (0 pts) to ≥ 30° (35 pts)' },
      { param: 'elevation', weight: '15%', pct: 15, detail: 'Linear: ≤ 200 m (0 pts) to ≥ 2,500 m (15 pts)' },
      { param: 'grid_infra_distance_km', weight: '15%', pct: 15, detail: 'Inverse: ≤ 5 km (15 pts) to ≥ 100 km or null (0 pts)' },
    ],
  },
  {
    key: 'nuclear',
    plantType: 'Nuclear',
    exclusions:
      'major_city_distance_km < 30 km, seismic_zone ≥ 4, population_density > 150/km² (50 km mean), missing/distant (>30 km) cooling water, OR urban/water/wetland/mangrove/snow/protected land cover',
    weights: [
      { param: 'water_distance_km', weight: '25%', pct: 25, detail: 'Inverse (freshwater or coastal): ≤ 2 km (25 pts) to ≥ 30 km (0 pts)' },
      { param: 'grid_infra_distance_km', weight: '20%', pct: 20, detail: 'Inverse: ≤ 5 km (20 pts) to ≥ 100 km or null (0 pts)' },
      { param: 'land_cover_type', weight: '20%', pct: 20, detail: 'Barren 1.00, scrub/grassland 0.85, cropland 0.60, forest 0.05 (heavy penalty); urban/wetland/water excluded' },
      { param: 'border_distance_km', weight: '15%', pct: 15, detail: 'Linear (farther preferred): ≤ 50 km (0 pts) to ≥ 300 km (15 pts)' },
      { param: 'slope', weight: '10%', pct: 10, detail: 'Inverse (flatter preferred): ≤ 2° (10 pts) to ≥ 12° (0 pts)' },
      { param: 'elevation', weight: '10%', pct: 10, detail: 'Inverse (lower/moderate preferred): ≤ 500 m (10 pts) to ≥ 1,500 m (0 pts)' },
    ],
  },
];

export default function AboutPage() {
  const location = useLocation();

  useEffect(() => {
    if (!location.hash) return;
    const id = location.hash.slice(1);
    const el = document.getElementById(id);
    if (!el) return;

    const rafId = requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('source-card-highlight');
    });

    const timeoutId = setTimeout(() => {
      el.classList.remove('source-card-highlight');
    }, 2400);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      el.classList.remove('source-card-highlight');
    };
  }, [location.hash]);

  return (
    <div className="page-shell">
      <main className="page-container">
        <section className="about-hero">
          <div className="eyebrow-pill">
            <span>Methodology &amp; Provenance</span>
          </div>
          <h1>About PowerSite</h1>
          <p>
            PowerSite evaluates 50 km × 50 km grid cells (PostgreSQL + PostGIS, SRID 4326) across
            the Indian subcontinent for Solar, Wind, Hydro, and Nuclear suitability, blindly
            validated against <code>1,201</code> real Indian power plants from the WRI Global Power
            Plant Database in <code>historical_plants</code>.
          </p>
        </section>

        {/* Per-Source Detail Cards */}
        <section className="about-section" aria-label="Data sources and cell parameters">
          <div>
            <h2 className="section-heading">Data Sources &amp; Cell Parameters</h2>
            <p className="section-sub">
              Every score-breakdown source link in Explore navigates directly to its dataset card
              below. Zero flat placeholder fields remain across all 13 spatial parameters.
            </p>
          </div>

          <div className="source-cards-grid">
            {SOURCE_CARDS.map((card) => (
              <article key={card.id} id={card.id} className="source-card">
                <div className="source-card-top">
                  <code className="source-param-code">{card.params}</code>
                  <div className="source-meta-chips">
                    <span className="unit-chip">{card.unit}</span>
                    <a href={`#${card.id}`} className={`anchor-chip ${card.accent}`}>
                      #{card.id}
                    </a>
                  </div>
                </div>
                <div className="source-dataset-row">
                  <span className="source-dataset-name">{card.dataset}</span>
                  <a
                    href={card.url}
                    target="_blank"
                    rel="noreferrer"
                    className="source-ext-link"
                  >
                    Source ↗
                  </a>
                </div>
                <p className="source-description">{card.description}</p>
                <p className="source-caveat">
                  <strong>Caveat:</strong> {card.caveat}
                </p>
              </article>
            ))}
          </div>

          <div className="additional-sources-card">
            <h3>Additional Platform &amp; Validation Sources</h3>
            <div className="additional-sources-grid">
              {ADDITIONAL_SOURCES.map((item) => (
                <div key={item.name} className="additional-source-item">
                  <strong>{item.name}</strong>
                  <span>{item.detail}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Scoring Methodology 2x2 Grid */}
        <section id="methodology" className="about-section" aria-label="Scoring methodology">
          <div>
            <h2 className="section-heading">Scoring Methodology</h2>
            <p className="section-sub">
              Each plant type produces a 0–100 score using clamped min-max linear scaling over
              weighted parameters. If any hard exclusion rule triggers, <code>excluded</code> is set
              to <code>true</code> and the score becomes <code>0</code> with an explicit{' '}
              <code>exclusion_reason</code>.
            </p>
          </div>

          <div className="methodology-grid">
            {SCORING_METHODOLOGY.map((item) => (
              <div key={item.key} className="methodology-card" data-plant={item.key}>
                <div className={`methodology-card-head ${item.key}`}>
                  <h3>{item.plantType}</h3>
                  <span className="methodology-max">100 PTS MAX</span>
                </div>
                <div className="methodology-card-body">
                  <ul className="weight-list">
                    {item.weights.map((w) => (
                      <li key={w.param}>
                        <div className="weight-head">
                          <code>{w.param}</code>
                          <span className="weight-pct">{w.weight}</span>
                        </div>
                        <div className="weight-bar-track" aria-hidden="true">
                          <div
                            className={`weight-bar-fill ${item.key}`}
                            style={{ width: `${w.pct}%` }}
                          />
                        </div>
                        <div className="weight-detail">{w.detail}</div>
                      </li>
                    ))}
                  </ul>
                  <div
                    className={`exclusion-callout ${
                      item.key === 'solar' || item.key === 'wind' ? 'exclusion-callout-none' : ''
                    }`}
                  >
                    <strong>Hard Exclusions:</strong> {item.exclusions}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Current Limitations Warm Ochre Callout */}
        <section className="limitations-box" aria-label="Current limitations">
          <div className="limitations-head">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 9v4M12 17h.01" />
              <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            </svg>
            <h2>Current Limitations</h2>
          </div>

          <ul className="limitations-list">
            <li>
              <strong>Non-modeled real-world factors:</strong> Land acquisition cost, local
              politics, rehabilitation/resettlement, and environmental or regulatory approvals (CRZ,
              forest clearances, atomic licensing, substation MVA headroom) are outside this
              screening model.
            </li>
            <li>
              <strong>Nuclear flat density cutoff (50 km &gt; 150/km²):</strong> Simplifies real
              Indian AERB siting radii (1.6 km exclusion / 5 km sterilized zones) rather than a
              uniform regional threshold. A tighter 10 km WorldPop gate was tested and rejected
              after post-construction plant/DAE colony disaggregation spikes (2,298–6,609/km²)
              confounded calibration; 10 km density remains display context only.
            </li>
            <li>
              <strong>Hydro river coverage &amp; coastal classification:</strong>{' '}
              <code>rivers-of-india</code> relation extracts omit some regional hill tributaries
              and reservoirs, and coastal proximity can override inland rivers when closer. Flat
              canal-drop dams (&lt; 2° slope) lose slope points without discharge (m³/s) data.
            </li>
            <li>
              <strong>Wind resolution, substations &amp; point scope:</strong> NASA POWER stays at
              50 m / ~50 km resolution (missing narrow mountain-pass gusts), OSM substation
              fallbacks lack uniform kV tagging, Mode 2 rankings cover 34 reference grid cells, and
              Mode 1 evaluates ~50 km × 50 km point-centered boxes rather than custom polygons.
            </li>
          </ul>
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span className="footer-label">PowerSite — India Power Plant Siting Advisor</span>
          <span className="footer-sources" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: 'var(--chrome-muted)' }}>
            PostGIS SRID 4326 · WRI 1,201-Plant Validation
          </span>
        </div>
      </footer>
    </div>
  );
}
