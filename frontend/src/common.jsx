import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export const REGIONS = [
  'Balikpapan Utara',
  'Balikpapan Selatan',
  'Balikpapan Timur',
  'Balikpapan Barat',
  'Balikpapan Tengah',
  'Balikpapan Kota'
];

export function usePageStyle(files, title) {
  const fileKey = files.join(',');

  useEffect(() => {
    document.title = title;
    const links = files.map((file) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = file;
      link.dataset.pageStylesheet = 'true';
      document.head.appendChild(link);
      return link;
    });

    return () => links.forEach((link) => link.remove());
  }, [fileKey, title]);
}

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v3m0 12v3M5.64 5.64l2.12 2.12m8.48 8.48 2.12 2.12M3 12h3m12 0h3M5.64 18.36l2.12-2.12m8.48-8.48 2.12-2.12" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="12" cy="12" r="1" fill="currentColor" />
      </svg>
    </span>
  );
}

export function PublicLayout({ children, page }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [locationsOpen, setLocationsOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle('menu-open', menuOpen);
    return () => document.body.classList.remove('menu-open');
  }, [menuOpen]);

  return (
    <div className={`app-layout ${desktopSidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <button
        className="sidebar-backdrop"
        type="button"
        style={{ border: 0, padding: 0 }}
        aria-label="Tutup menu"
        onClick={() => setMenuOpen(false)}
      />
      <aside
        id="primary-sidebar"
        className="sidebar"
        aria-label="Menu utama"
        aria-hidden={desktopSidebarCollapsed}
        inert={desktopSidebarCollapsed}
      >
        <div className="sidebar-header">
          <Link className="brand" to="/" aria-label="SensorTE2, beranda" onClick={() => setMenuOpen(false)}>
            <BrandMark />SensorTE2
          </Link>
          <button
            className="sidebar-close"
            type="button"
            aria-label="Tutup menu"
            onClick={() => {
              setDesktopSidebarCollapsed(true);
              setMenuOpen(false);
            }}
          >
            <span aria-hidden="true">&times;</span>
          </button>
        </div>
        <p className="nav-label">Menu Utama</p>
        <nav className="sidebar-nav">
          <Link className={`nav-link ${page === 'home' ? 'active' : ''}`} to="/" onClick={() => setMenuOpen(false)}>
            <span aria-hidden="true">⌂</span>Beranda
          </Link>
          <Link className={`nav-link ${page === 'portfolio' ? 'active' : ''}`} to="/portofolio" onClick={() => setMenuOpen(false)}>
            <span aria-hidden="true">↗</span>Portofolio
          </Link>
          <Link className="nav-link" to="/dashboard" onClick={() => setMenuOpen(false)}>
            <span aria-hidden="true">▦</span>Dashboard
          </Link>
          <button
            className="nav-accordion-trigger"
            type="button"
            aria-expanded={locationsOpen}
            onClick={() => setLocationsOpen((open) => !open)}
          >
            <span aria-hidden="true">⌖</span><span>Lokasi</span><span className="nav-chevron" aria-hidden="true">⌄</span>
          </button>
          {locationsOpen && (
            <div className="nav-submenu">
              {REGIONS.map((region) => (
                <Link
                  className="submenu-link"
                  key={region}
                  to={`/?wilayah=${encodeURIComponent(region)}#lokasi-sensor`}
                  onClick={() => setMenuOpen(false)}
                >
                  <span>{region}</span><span className="submenu-dot" aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
        </nav>
        <div className="sidebar-note">
          <strong>Akses Dashboard Terproteksi</strong><br />
          Masuk terlebih dahulu untuk melihat grafik dan data sensor per kecamatan.
          <br />
          <Link className="sidebar-note-cta" to="/login" onClick={() => setMenuOpen(false)}>Masuk sekarang &rarr;</Link>
        </div>
      </aside>

      <div className="main-area">
        <div className="page-shell">
          <header className="topbar">
            <div className="topbar-left">
              <button
                className="menu-toggle desktop-sidebar-toggle"
                type="button"
                aria-controls="primary-sidebar"
                aria-expanded={!desktopSidebarCollapsed}
                onClick={() => setDesktopSidebarCollapsed((collapsed) => !collapsed)}
              >
                <span aria-hidden="true">{desktopSidebarCollapsed ? '☰' : '×'}</span>
                Menu
              </button>
              <button
                className="menu-toggle"
                type="button"
                aria-label="Buka menu"
                aria-expanded={menuOpen}
                onClick={() => {
                  setDesktopSidebarCollapsed(false);
                  setMenuOpen(true);
                }}
              >
                <span aria-hidden="true">☰</span>Menu
              </button>
              <Link className="brand mobile-brand" to="/"><BrandMark />SensorTE2</Link>
              <span className="home-label">{page === 'home' ? 'Beranda' : 'Portofolio Sistem'}</span>
            </div>
            <div className="header-actions">
              <Link className="topbar-login" to="/dashboard">Masuk ke Dashboard</Link>
            </div>
          </header>
          <main>{children}</main>
          <footer>
            <span>SensorTE2 · Monitoring Sensor Kota Balikpapan</span>
            <span>6 Kecamatan Kota Balikpapan</span>
          </footer>
        </div>
      </div>
    </div>
  );
}

export async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    },
    cache: 'no-store'
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Permintaan gagal (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export function formatDate(value, options = {}) {
  if (!value) return 'Waktu tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(options.seconds ? { second: '2-digit' } : {})
  }).format(date);
}
