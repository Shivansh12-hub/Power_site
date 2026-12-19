import { Link, NavLink, useLocation } from 'react-router-dom';

export default function Navbar() {
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <nav className={`main-nav ${isHome ? 'main-nav-minimal' : ''}`} aria-label="Primary navigation">
      <div className="nav-left">
        <Link to="/" className="nav-brand">
          <strong>PowerSite</strong>
        </Link>
        {!isHome && <span className="nav-subtitle">India Power Plant Siting Advisor</span>}
      </div>

      <div className="nav-links">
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
          to="/about"
          className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
        >
          About
        </NavLink>
      </div>
    </nav>
  );
}
