import { Link, NavLink, useLocation } from 'react-router-dom';

export default function Navbar() {
  const location = useLocation();
  const isExplore = location.pathname === '/explore';

  return (
    <header
      className={`main-nav ${isExplore ? 'main-nav-dark' : 'main-nav-editorial'}`}
    >
      <div className={`nav-inner ${isExplore ? 'nav-inner-fluid' : ''}`}>
        <Link to="/" className="nav-brand">
          <span className="nav-brand-mark" aria-hidden="true">
            <svg
              width={isExplore ? 18 : 20}
              height={isExplore ? 18 : 20}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="7.5" />
              <circle cx="12" cy="12" r="2.2" fill="#C88719" stroke="none" />
              <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" />
            </svg>
          </span>
          <span className="nav-brand-text">
            <span className="nav-brand-title">PowerSite</span>
            {!isExplore && <span className="nav-brand-sub">INDIA SITING ATLAS</span>}
          </span>
        </Link>

        <nav className="nav-links" aria-label="Primary navigation">
          <NavLink
            to="/"
            end
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Home
          </NavLink>
          <NavLink
            to="/explore"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Explore
          </NavLink>
          <NavLink
            to="/plants"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            Plants
          </NavLink>
          <NavLink
            to="/about"
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            About
          </NavLink>
        </nav>
      </div>
    </header>
  );
}
