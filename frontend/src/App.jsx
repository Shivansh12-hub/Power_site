import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import HomePage from './pages/HomePage';
import ExplorePage from './pages/ExplorePage';
import ReportPage from './pages/ReportPage';
import PlantsPage from './pages/PlantsPage';
import AboutPage from './pages/AboutPage';

export function AppRoutes() {
  const location = useLocation();
  const isExplore = location.pathname === '/explore';

  return (
    <div className={`app-shell ${isExplore ? 'app-shell-explore' : ''}`}>
      <Navbar />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/explore" element={<ExplorePage />} />
        <Route path="/explore/report" element={<ReportPage />} />
        <Route path="/plants" element={<PlantsPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
