import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate
} from 'react-router-dom';
import { requestJson, usePageStyle } from './common';
import Home from './pages/Home';
import Login from './pages/Login';
import Portfolio from './pages/Portfolio';
import Dashboard from './pages/Dashboard';

function DashboardRedirect() {
  usePageStyle(['/css/dashboard.css'], 'Dashboard — SensorTE2');
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    requestJson('/api/me')
      .then((user) => {
        if (!active) return;
        const target = user.role === 'admin' ? '/dashboard/admin' : '/dashboard/user';
        navigate(`${target}${location.search}`, { replace: true });
      })
      .catch((error) => {
        if (active && error.status === 401) {
          navigate(`/login?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`, { replace: true });
        } else if (active) {
          setError(error.message || 'Sesi tidak dapat diverifikasi.');
        }
      });
    return () => { active = false; };
  }, [location.pathname, location.search, navigate]);

  return <main className="dashboard-shell"><div className="empty-state">{error || 'Mengarahkan ke dashboard...'}</div></main>;
}

function NotFound() {
  usePageStyle(['/css/styles.css'], 'Halaman tidak ditemukan — SensorTE2');
  return (
    <main className="page-shell">
      <section className="portfolio-hero">
        <p className="eyebrow">404</p>
        <h1>Halaman tidak ditemukan.</h1>
        <p>Alamat yang dibuka tidak tersedia.</p>
        <Link className="topbar-login" to="/">Kembali ke beranda</Link>
      </section>
    </main>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/portofolio" element={<Portfolio />} />
        <Route path="/dashboard" element={<DashboardRedirect />} />
        <Route path="/dashboard/user" element={<Dashboard />} />
        <Route path="/dashboard/admin" element={<Dashboard adminOnly />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<App />);
