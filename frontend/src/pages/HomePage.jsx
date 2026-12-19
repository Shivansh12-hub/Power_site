import { Link } from 'react-router-dom';

const HOW_IT_WORKS_STEPS = [
  {
    step: '1',
    title: 'Choose a Siting Mode',
    description:
      'Start with a specific spot on the map ("By Location") or pick a generation technology ("By Plant Type") to scan across India.',
  },
  {
    step: '2',
    title: 'Review Scored & Excluded Cells',
    description:
      'Each 50 km grid cell is scored from 0 to 100 using resource, terrain, water, and grid proximity metrics, with hard safety exclusions flagged.',
  },
  {
    step: '3',
    title: 'Inspect the Parameter Breakdown',
    description:
      'Click any cell or map point to audit exact point contributions per parameter or the specific reason a technology is excluded.',
  },
];

export default function HomePage() {
  return (
    <div className="page-container">
      <section className="hero-section">
        <h1>PowerSite</h1>
        <p className="hero-tagline">
          Data-driven power plant siting for the Indian subcontinent
        </p>

        <div className="cta-grid">
          <div className="cta-card">
            <h2>I have a location</h2>
            <p>
              Click any point on the map to evaluate Solar, Wind, Hydro, and Nuclear suitability side
              by side for that cell.
            </p>
            <Link to="/explore?mode=location" className="cta-btn cta-primary">
              Inspect a Location
            </Link>
          </div>

          <div className="cta-card">
            <h2>I want to build a specific plant type</h2>
            <p>
              Filter and rank candidate regions across India for Solar, Wind, Hydro, or Nuclear
              with exclusions highlighted.
            </p>
            <Link to="/explore?mode=plant" className="cta-btn cta-secondary">
              Filter by Plant Type
            </Link>
          </div>
        </div>
      </section>

      <section className="info-section">
        <h2>The Problem</h2>
        <p>
          Siting utility-scale power plants requires balancing solar and wind potential, terrain
          slope, freshwater or coastal cooling access, grid proximity, population buffers, and
          seismic hazard across vast geographic regions. Today, planners and governments lack an
          integrated, transparent, data-driven spatial tool spanning multiple plant technologies and
          consistent exclusion constraints before commissioning costly ground surveys.
        </p>
      </section>

      <section className="info-section">
        <h2>How It Works</h2>
        <div className="steps-grid">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <div key={item.step} className="step-card">
              <div className="step-number">Step {item.step}</div>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
