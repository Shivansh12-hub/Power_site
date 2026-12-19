const CELL_PARAMETERS = [
  { name: 'solar_irradiance', unit: 'kWh/m2/day', source: 'Real data: Global Solar Atlas LTA API (annual GHI / 365)' },
  { name: 'wind_speed', unit: 'm/s at 50m', source: 'Real data: NASA POWER climatology (WS50M annual avg; Global Wind Atlas skipped — no point-query JSON API)' },
  { name: 'elevation & slope', unit: 'meters & degrees', source: 'Real data: Local CGIAR-CSI SRTM v4.1 (90m India GeoTIFF) + max 1 km cardinal gradient slope' },
  { name: 'water_distance_km & water_type', unit: "km ('freshwater' | 'coastal' | null)", source: 'Real data: Natural Earth 1:10m coastline & lakes + pre-clipped OSM India rivers GeoJSON (minimum across 7x7 cell grid)' },
  { name: 'population_density (50km) & population_density_local_10km', unit: 'people/km2', source: 'Real data: WorldPop 2020 1 km UN-adjusted (50 km 7x7 cell mean for Nuclear exclusion + centered ~10 km x 10 km mean as supplementary context)' },
  { name: 'major_city_distance_km', unit: 'km (500,000+ pop)', source: 'Real data: GeoNames cities15000 (102 Indian 500k+ cities, WGS84 geodesic)' },
  { name: 'seismic_zone', unit: '2–5 (BIS IS 1893 zoning)', source: 'Real vector boundaries: BIS IS 1893:2016 Zones II–V shapefile (data.gov.in via BharAtlas / india-geodata, centroid point-in-polygon)' },
  { name: 'land_cover_type', unit: 'categorical text', source: 'Real data: ESA WorldCover 2021 v200 local India 40m mosaic (7x7 grid mode across ~50 km cell)' },
  { name: 'grid_infra_distance_km', unit: 'km (nullable)', source: 'Real OSM features: Local PostGIS grid_infrastructure (Geofabrik india-latest.osm.pbf >=132 kV power=line primary or power=substation fallback, 7x7 grid mean)' },
  { name: 'border_distance_km', unit: 'km (nullable)', source: 'Real data: Natural Earth 1:10m India land borders (WGS84 geodesic distance)' },
];

const SCORING_METHODOLOGY = [
  {
    plantType: 'Solar',
    exclusions: 'None',
    weights: [
      { param: 'solar_irradiance', weight: '40%', detail: 'Min-max linear: <= 3.5 kWh/m2/day (0 pts) to >= 6.5 (40 pts)' },
      { param: 'slope', weight: '20%', detail: 'Inverse linear (flatter preferred): <= 2° (20 pts) to >= 15° (0 pts)' },
      { param: 'grid_infra_distance_km', weight: '20%', detail: 'Inverse linear (closer preferred): <= 5 km (20 pts) to >= 100 km or null (0 pts)' },
      { param: 'land_cover_type', weight: '20%', detail: 'Barren/desert 1.00, scrub/grassland 0.80, agricultural 0.70, forest 0.15, urban/water 0.00' },
    ],
  },
  {
    plantType: 'Wind',
    exclusions: 'None',
    weights: [
      { param: 'wind_speed', weight: '50%', detail: 'Min-max linear: <= 4.0 m/s (0 pts) to >= 9.0 m/s (50 pts)' },
      { param: 'elevation', weight: '15%', detail: 'Piecewise ridgeline curve: 0 m (0.65) -> 300–1200 m (1.00) -> >= 3000 m (0.00)' },
      { param: 'grid_infra_distance_km', weight: '20%', detail: 'Inverse linear (closer preferred): <= 5 km (20 pts) to >= 100 km or null (0 pts)' },
      { param: 'land_cover_type', weight: '15%', detail: 'Barren/scrub 0.95, coastal/agricultural 0.90, dry plateau 0.80, forest 0.20, urban/water 0.00' },
    ],
  },
  {
    plantType: 'Hydro',
    exclusions: "water_type !== 'freshwater' OR water_distance_km > 5 km (or missing)",
    weights: [
      { param: 'water_distance_km', weight: '35%', detail: 'Inverse linear (closer preferred): <= 0.5 km (35 pts) to 5.0 km (0 pts)' },
      { param: 'slope', weight: '35%', detail: 'Min-max linear (steeper favored for hydraulic head): <= 2° (0 pts) to >= 30° (35 pts)' },
      { param: 'elevation', weight: '15%', detail: 'Min-max linear: <= 200 m (0 pts) to >= 2500 m (15 pts)' },
      { param: 'grid_infra_distance_km', weight: '15%', detail: 'Inverse linear: <= 5 km (15 pts) to >= 100 km or null (0 pts)' },
    ],
  },
  {
    plantType: 'Nuclear',
    exclusions:
      "major_city_distance_km < 30 km, seismic_zone >= 4, population_density > 150/km2 (50 km mean), water_type null / > 30 km, OR urban/water/wetland/mangrove/snow/protected land cover",
    weights: [
      { param: 'water_distance_km', weight: '25%', detail: 'Inverse linear (freshwater or coastal): <= 2 km (25 pts) to >= 30 km (0 pts)' },
      { param: 'grid_infra_distance_km', weight: '20%', detail: 'Inverse linear: <= 5 km (20 pts) to >= 100 km or null (0 pts)' },
      { param: 'border_distance_km', weight: '15%', detail: 'Min-max linear (farther preferred, land border assumption): <= 50 km (0 pts) to >= 300 km (15 pts)' },
      { param: 'land_cover_type', weight: '20%', detail: 'Barren 1.00, scrub/grassland 0.85, cropland 0.60, forest 0.05 (heavy penalty), wetland/urban/water excluded' },
      { param: 'slope', weight: '10%', detail: 'Inverse linear (flatter preferred): <= 2° (10 pts) to >= 12° (0 pts)' },
      { param: 'elevation', weight: '10%', detail: 'Inverse linear (lower/moderate preferred): <= 500 m (10 pts) to >= 1500 m (0 pts)' },
    ],
  },
];

export default function AboutPage() {
  return (
    <div className="page-container">
      <section className="info-section">
        <h1>About PowerSite</h1>
        <p>
          PowerSite evaluates 50 km × 50 km grid cells (PostgreSQL + PostGIS, SRID 4326) across the
          Indian subcontinent for Solar, Wind, Hydro, and Nuclear suitability, blindly validated
          against <code>1,201</code> real Indian power plants from the WRI Global Power Plant Database
          in <code>historical_plants</code>.
        </p>
      </section>

      <section className="info-section">
        <h2>Data Sources &amp; Cell Parameters</h2>
        <table className="data-table">
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Unit / Type</th>
              <th>Source &amp; Current Status</th>
            </tr>
          </thead>
          <tbody>
            {CELL_PARAMETERS.map((item) => (
              <tr key={item.name}>
                <td><code>{item.name}</code></td>
                <td>{item.unit}</td>
                <td>{item.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="info-section">
        <h2>Scoring Methodology</h2>
        <p>
          Each plant type produces a 0–100 score using clamped min-max linear scaling over weighted
          parameters. If any hard exclusion rule triggers, <code>excluded</code> is set to{' '}
          <code>true</code> and the score becomes <code>0</code> with an explicit{' '}
          <code>exclusion_reason</code>.
        </p>
        <div className="methodology-grid">
          {SCORING_METHODOLOGY.map((item) => (
            <div key={item.plantType} className="methodology-card">
              <h3>{item.plantType}</h3>
              <p className="exclusion-note">
                <strong>Hard Exclusions:</strong> {item.exclusions}
              </p>
              <ul className="weight-list">
                {item.weights.map((w) => (
                  <li key={w.param}>
                    <div className="weight-head">
                      <code>{w.param}</code>
                      <strong>{w.weight}</strong>
                    </div>
                    <div className="weight-detail">{w.detail}</div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="info-section limitations-box">
        <h2>Current Limitations</h2>
        <ul>
          <li>
            <strong>Non-modeled real-world factors:</strong> Land acquisition cost, local politics,
            rehabilitation/resettlement, and environmental or regulatory approvals (CRZ, forest
            clearances, atomic licensing) are not modeled.
          </li>
          <li>
            <strong>Data resolution &amp; aggregation caveats (zero placeholder fields remain):</strong>{' '}
            All <code>cell_parameters</code> across both the 34 reference grid cells and live{' '}
            <code>Mode 1</code> queries across India use the same local &amp; live geospatial
            datasets (Global Solar Atlas, NASA POWER 50 m wind, local CGIAR-CSI SRTM v4.1 90 m
            DEM, local merged 40 m ESA WorldCover 2021, Natural Earth borders &amp; coastlines +
            OSM India rivers, WorldPop 2020, GeoNames 500k+ cities, BIS IS 1893:2016 seismic
            polygons, and local PostGIS <code>grid_infrastructure</code> extracted from Geofabrik{' '}
            <code>india-latest.osm.pbf</code>). Key remaining caveats: OSM grid distance now filters{' '}
            <code>power=line</code> to <code>voltage_kv &gt;= 132</code> (falling back to local{' '}
            <code>power=substation</code> features when no HV line sits within 25 km, averaged over{' '}
            the 7×7 grid), though substations themselves lack uniform voltage tags; NASA POWER{' '}
            remains at 50 m / ~50 km resolution pending 100 m Global Wind Atlas rasters; WorldPop{' '}
            50 km means average localized towns across candidate boxes, and a flat 150/km² density threshold
            simplifies real Indian AERB exclusion-zone radii (a tighter 10 km WorldPop radius was tested and
            rejected after post-construction plant/colony disaggregation spikes confounded calibration, leaving
            the 50 km mean active and keeping 10 km density as display context);{' '}
            <code>rivers-of-india</code> relation extracts omit some regional hill tributaries; and
            Mode 2 ranked filtering still uses the 34 reference grid cells pending full subcontinent
            gridding.
          </li>
          <li>
            <strong>Point inspection only:</strong> Mode 1 evaluates ~50 km × 50 km boxes centered
            on searched places or single-point clicks across India; interactive polygon/region
            drawing is deferred to a later step.
          </li>
        </ul>
      </section>
    </div>
  );
}
