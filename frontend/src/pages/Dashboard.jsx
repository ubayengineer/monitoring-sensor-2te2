import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BrandMark,
  CloseIcon,
  MenuIcon,
  NavigationIcon,
  REGIONS,
  formatDate,
  requestJson,
  usePageStyle
} from '../common';

const METRICS = {
  suhu: { label: 'Suhu', unit: '°C', scale: 45 },
  kelembapan: { label: 'Kelembapan', unit: '%', scale: 100 },
  asap: { label: 'Gas/Asap (MQ-2)', unit: 'skala 0–500', scale: 500, safeMax: 100, warningMax: 300 },
  udara: { label: 'Debu PM2.5', unit: 'µg/m³', scale: 150, safeMax: 55, warningMax: 150 }
};
const ALARM_METRICS = ['suhu', 'asap', 'udara'];
const STATUS = {
  safe: { label: 'Aman', color: '#1f8a6b', priority: 0 },
  warning: { label: 'Waspada', color: '#c27f0a', priority: 1 },
  danger: { label: 'Bahaya', color: '#d2453d', priority: 2 },
  neutral: { label: 'Data tidak lengkap', color: '#7b8e99', priority: -1 },
  info: { label: 'Informasi', color: '#0b5c7a', priority: -1 }
};
const CHART_COLORS = ['#0b5c7a', '#c27f0a', '#1f8a6b', '#d2453d', '#083f55', '#5d7280'];
const PAGE_SIZE = 25;

function formatValue(value, digits = 1) {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('id-ID', { maximumFractionDigits: digits }) : '—';
}

function classify(metric, rawValue) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') return 'neutral';
  const value = Number(rawValue);
  if (!Number.isFinite(value)) return 'neutral';
  const rule = METRICS[metric];
  if (metric === 'suhu') {
    if (value > 35) return 'danger';
    return value > 32 ? 'warning' : 'safe';
  }
  if (metric === 'kelembapan') return 'info';
  if (value > rule.warningMax) return 'danger';
  return value > rule.safeMax ? 'warning' : 'safe';
}

function overallStatus(sensor) {
  const statuses = ALARM_METRICS.map((metric) => classify(metric, sensor[metric]));
  if (statuses.includes('neutral')) return 'neutral';
  return statuses.reduce((worst, status) => STATUS[status].priority > STATUS[worst].priority ? status : worst, 'safe');
}

function StatusBadge({ status, className = 'status-pill' }) {
  return <span className={`${className} ${status}`}>{STATUS[status].label}</span>;
}

function Gauge({ metric, value }) {
  const rule = METRICS[metric];
  const status = classify(metric, value);
  const numeric = Number(value);
  const progress = Number.isFinite(numeric) ? Math.max(0, Math.min(100, (numeric / rule.scale) * 100)) : 0;
  const shown = formatValue(value, metric === 'suhu' || metric === 'kelembapan' ? 1 : 0);
  return (
    <div className="gauge">
      <div
        className="gauge-ring"
        style={{ '--progress': `${progress}%`, '--gauge-color': STATUS[status].color }}
        role="img"
        aria-label={`${rule.label}: ${shown} ${rule.unit}, status ${STATUS[status].label}`}
      >
        <div className="gauge-inner"><span className="gauge-value">{shown}</span></div>
      </div>
      <span className="gauge-label">{rule.label} · {rule.unit}</span>
      <span className={`gauge-status ${status}`}>{STATUS[status].label}</span>
    </div>
  );
}

function SensorCards({ sensors, region, busy }) {
  if (busy) return <div className="empty-state">Memuat pembacaan sensor...</div>;
  if (!sensors.length) {
    return <div className="empty-state">Belum ada data untuk {region}. Data sensor perlu menyertakan wilayah dan sensor_id.</div>;
  }
  return sensors.map((sensor, index) => {
    const status = overallStatus(sensor);
    return (
      <article className="sensor-card" key={`${sensor.sensor_id || 'sensor'}-${index}`}>
        <div className="sensor-card-header">
          <div>
            <div className="sensor-id">Sensor {sensor.sensor_id || 'tanpa ID'}</div>
            <div className="sensor-location">{sensor.wilayah || region}</div>
            <div className="sensor-time">Terakhir dibaca {formatDate(sensor.waktu, { seconds: true })}</div>
          </div>
          <StatusBadge status={status} />
        </div>
        <div className="gauge-grid">
          {Object.keys(METRICS).map((metric) => <Gauge key={metric} metric={metric} value={sensor[metric]} />)}
        </div>
      </article>
    );
  });
}

function HistoryChart({ records, metric }) {
  const canvasRef = useRef(null);
  const series = useMemo(() => {
    const grouped = new Map();
    records.forEach((record) => {
      if (record[metric] === null || record[metric] === undefined || String(record[metric]).trim() === '') return;
      const value = Number(record[metric]);
      const date = new Date(record.waktu);
      if (!Number.isFinite(value) || Number.isNaN(date.getTime())) return;
      const sensorId = String(record.sensor_id || 'Sensor');
      if (!grouped.has(sensorId)) grouped.set(sensorId, []);
      grouped.get(sensorId).push({ date, value });
    });
    return Array.from(grouped, ([sensorId, unsortedPoints]) => {
      const points = unsortedPoints.sort((a, b) => a.date - b.date);
      const sampledPoints = points.length <= 240
        ? points
        : Array.from({ length: 240 }, (_, index) => points[Math.round(index * (points.length - 1) / 239)]);
      return { sensorId, points: sampledPoints };
    });
  }, [records, metric]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const draw = () => {
      const context = canvas.getContext('2d');
      if (!context) return;
      const bounds = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      const width = Math.max(bounds.width, 300);
      const height = Math.max(bounds.height, 200);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      if (!series.length) return;

      const allValues = series.flatMap((item) => item.points.map((point) => point.value));
      const allTimes = series.flatMap((item) => item.points.map((point) => point.date.getTime()));
      let minimum = Math.min(...allValues);
      let maximum = Math.max(...allValues);
      if (minimum === maximum) { minimum -= 1; maximum += 1; }
      const padding = (maximum - minimum) * 0.12;
      minimum -= padding;
      maximum += padding;
      let firstTime = Math.min(...allTimes);
      let lastTime = Math.max(...allTimes);
      if (firstTime === lastTime) { firstTime -= 30000; lastTime += 30000; }

      const margin = { top: 12, right: 15, bottom: 40, left: 48 };
      const plotWidth = width - margin.left - margin.right;
      const plotHeight = height - margin.top - margin.bottom;
      const x = (date) => margin.left + ((date.getTime() - firstTime) / (lastTime - firstTime)) * plotWidth;
      const y = (value) => margin.top + ((maximum - value) / (maximum - minimum)) * plotHeight;
      context.font = '10px system-ui, sans-serif';
      context.textBaseline = 'middle';

      for (let line = 0; line <= 4; line += 1) {
        const value = maximum - ((maximum - minimum) * line) / 4;
        const lineY = margin.top + (plotHeight * line) / 4;
        context.strokeStyle = '#edf1ed';
        context.beginPath();
        context.moveTo(margin.left, lineY);
        context.lineTo(width - margin.right, lineY);
        context.stroke();
        context.fillStyle = '#8c978f';
        context.textAlign = 'right';
        context.fillText(formatValue(value, 1), margin.left - 8, lineY);
      }

      series.forEach((item, index) => {
        const color = CHART_COLORS[index % CHART_COLORS.length];
        context.strokeStyle = color;
        context.lineWidth = 2;
        context.lineJoin = 'round';
        context.lineCap = 'round';
        context.beginPath();
        item.points.forEach((point, pointIndex) => {
          if (pointIndex === 0) context.moveTo(x(point.date), y(point.value));
          else context.lineTo(x(point.date), y(point.value));
        });
        context.stroke();
        if (item.points.length === 1) {
          context.fillStyle = color;
          context.beginPath();
          context.arc(x(item.points[0].date), y(item.points[0].value), 3, 0, Math.PI * 2);
          context.fill();
        }
      });

      context.fillStyle = '#8c978f';
      context.textAlign = 'center';
      context.textBaseline = 'top';
      for (let tick = 0; tick < 5; tick += 1) {
        const time = firstTime + ((lastTime - firstTime) * tick) / 4;
        const date = new Date(time);
        const longRange = lastTime - firstTime > 24 * 60 * 60 * 1000;
        context.fillText(
          new Intl.DateTimeFormat('id-ID', longRange ? { day: '2-digit', month: 'short' } : { hour: '2-digit', minute: '2-digit' }).format(date),
          x(date),
          height - margin.bottom + 12
        );
      }
    };

    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [series]);

  return (
    <div className="chart-card">
      <div className="chart-legend">
        {series.map((item, index) => (
          <span className="legend-item" key={item.sensorId}>
            <span className="legend-swatch" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
            {item.sensorId}
          </span>
        ))}
      </div>
      <div className="chart-wrap"><canvas ref={canvasRef} role="img" aria-label="Grafik riwayat pembacaan sensor" /></div>
      {!series.length && <p className="chart-empty">Belum ada riwayat sensor untuk parameter ini.</p>}
    </div>
  );
}

function Dashboard({ adminOnly = false }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialRegion = searchParams.get('wilayah');
  const region = REGIONS.includes(initialRegion) ? initialRegion : REGIONS[0];
  usePageStyle(['/css/dashboard.css'], `${region} — Dashboard ${adminOnly ? 'Admin' : 'User'} · SensorTE2`);
  const [user, setUser] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [sensors, setSensors] = useState([]);
  const [records, setRecords] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');
  const [metric, setMetric] = useState('suhu');
  const [page, setPage] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [adminTab, setAdminTab] = useState('monitoring');
  const [users, setUsers] = useState([]);
  const [locks, setLocks] = useState([]);
  const [logs, setLogs] = useState([]);
  const [accountFeedback, setAccountFeedback] = useState(null);
  const [securityFeedback, setSecurityFeedback] = useState(null);
  const [adminBusy, setAdminBusy] = useState(false);
  const lastHistoryReload = useRef(0);

  useEffect(() => {
    document.body.classList.toggle('menu-open', menuOpen);
    return () => document.body.classList.remove('menu-open');
  }, [menuOpen]);

  useEffect(() => {
    let active = true;
    requestJson('/api/me')
      .then((currentUser) => {
        if (!active) return;
        setUser(currentUser);
        if (adminOnly && currentUser.role !== 'admin') navigate('/dashboard/user', { replace: true });
      })
      .catch((requestError) => {
        if (!active) return;
        if (requestError.status === 401) navigate('/login', { replace: true });
        else setError(requestError.message);
      })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, [adminOnly, navigate]);

  useEffect(() => {
    if (!user || (adminOnly && user.role !== 'admin')) return undefined;
    let active = true;
    const loadRegion = async (includeHistory) => {
      if (document.hidden) return;
      try {
        const encoded = encodeURIComponent(region);
        const [latest, history] = await Promise.all([
          requestJson(`/api/sensor?wilayah=${encoded}`),
          includeHistory
            ? requestJson(`/api/history?wilayah=${encoded}`)
            : Promise.resolve(null)
        ]);
        if (!active) return;
        setSensors(latest);
        if (history) {
          setRecords(history);
          lastHistoryReload.current = Date.now();
        }
        setConnected(true);
        setUpdatedAt(new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date()));
        setError('');
      } catch (requestError) {
        if (!active) return;
        setConnected(false);
        setError(requestError.message || 'Data sensor belum dapat dimuat.');
        if (requestError.status === 401) navigate('/login', { replace: true });
      } finally {
        if (active) setLoading(false);
      }
    };

    setLoading(true);
    setPage(0);
    loadRegion(true);
    const timer = window.setInterval(() => {
      loadRegion(Date.now() - lastHistoryReload.current >= 60000);
    }, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [adminOnly, navigate, region, refreshVersion, user]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    requestJson('/api/summary')
      .then((data) => { if (active) setSummaries(data.regions || []); })
      .catch((requestError) => {
        if (active) setError((current) => current || requestError.message);
      });
    return () => { active = false; };
  }, [refreshVersion, user]);

  useEffect(() => {
    if (!user || user.role !== 'admin') return undefined;
    let active = true;
    const loadAdminData = async () => {
      try {
        if (adminTab === 'accounts') {
          const result = await requestJson('/api/admin/users');
          if (active) setUsers(result.users || []);
        } else if (adminTab === 'security') {
          const result = await requestJson('/api/admin/security');
          if (active) {
            setLocks(result.locks || []);
            setLogs(result.logs || []);
          }
        }
      } catch (requestError) {
        if (active) {
          const feedback = { type: 'error', message: requestError.message };
          if (adminTab === 'security') setSecurityFeedback(feedback);
          else setAccountFeedback(feedback);
          if (requestError.status === 401) navigate('/login', { replace: true });
        }
      }
    };
    loadAdminData();
    return () => { active = false; };
  }, [adminTab, navigate, user]);

  const statusCounts = useMemo(() => {
    const counts = { safe: 0, warning: 0, danger: 0, neutral: 0 };
    sensors.forEach((sensor) => { counts[overallStatus(sensor)] += 1; });
    return counts;
  }, [sensors]);
  const activeSensorCount = useMemo(() => {
    const now = Date.now();
    return sensors.filter((sensor) => {
      const observedAt = new Date(sensor.waktu).getTime();
      return Number.isFinite(observedAt) && observedAt <= now && now - observedAt <= 60000;
    }).length;
  }, [sensors]);
  const totalPages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const visibleRecords = records.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selectedSummary = summaries.find((item) => item.wilayah === region);

  function chooseRegion(nextRegion) {
    setSearchParams((current) => {
      const updated = new URLSearchParams(current);
      updated.set('wilayah', nextRegion);
      return updated;
    });
  }

  async function logout() {
    setMenuOpen(false);
    try {
      await requestJson('/api/logout', { method: 'POST' });
      navigate('/login', { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'Sesi belum dapat diakhiri.');
    }
  }

  async function deleteSensor(recordId) {
    try {
      await requestJson(`/api/admin/sensor/${encodeURIComponent(recordId)}`, { method: 'DELETE' });
      setRefreshVersion((value) => value + 1);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function refreshAdminData() {
    setAdminBusy(true);
    try {
      if (adminTab === 'accounts') {
        const result = await requestJson('/api/admin/users');
        setUsers(result.users || []);
      } else {
        const result = await requestJson('/api/admin/security');
        setLocks(result.locks || []);
        setLogs(result.logs || []);
      }
    } catch (requestError) {
      const feedback = { type: 'error', message: requestError.message };
      if (adminTab === 'security') setSecurityFeedback(feedback);
      else setAccountFeedback(feedback);
    } finally {
      setAdminBusy(false);
    }
  }

  async function refreshAfterAccountChange() {
    const [userResult, securityResult] = await Promise.all([
      requestJson('/api/admin/users'),
      requestJson('/api/admin/security')
    ]);
    setUsers(userResult.users || []);
    setLocks(securityResult.locks || []);
    setLogs(securityResult.logs || []);
  }

  async function changeUser(name, patch) {
    try {
      await requestJson(`/api/admin/users/${encodeURIComponent(name)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      setAccountFeedback({ type: 'success', message: `Akun "${name}" berhasil diperbarui.` });
      await refreshAfterAccountChange();
    } catch (requestError) {
      setAccountFeedback({ type: 'error', message: requestError.message });
    }
  }

  async function unlockAccount(name) {
    try {
      await requestJson(`/api/admin/users/${encodeURIComponent(name)}/unlock`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      setAccountFeedback({ type: 'success', message: `Kunci anti brute force untuk "${name}" telah dibuka.` });
      await refreshAfterAccountChange();
    } catch (requestError) {
      setAccountFeedback({ type: 'error', message: requestError.message });
    }
  }

  async function removeUser(name) {
    if (!window.confirm(`Yakin ingin menghapus akun "${name}" secara permanen?`)) return;
    try {
      await requestJson(`/api/admin/users/${encodeURIComponent(name)}`, { method: 'DELETE' });
      setAccountFeedback({ type: 'success', message: `Akun "${name}" berhasil dihapus.` });
      await refreshAfterAccountChange();
    } catch (requestError) {
      setAccountFeedback({ type: 'error', message: requestError.message });
    }
  }

  async function unlockSecurityLock(key) {
    try {
      await requestJson('/api/admin/security/unlock', {
        method: 'POST',
        body: JSON.stringify({ key })
      });
      setSecurityFeedback({ type: 'success', message: 'Blokir login berhasil dibuka.' });
      await refreshAfterAccountChange();
    } catch (requestError) {
      setSecurityFeedback({ type: 'error', message: requestError.message });
    }
  }

  async function createUser(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await requestJson('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          nama: formData.get('nama'),
          password: formData.get('password'),
          role: formData.get('role'),
          status: formData.get('status')
        })
      });
      form.reset();
      setAccountFeedback({ type: 'success', message: 'Akun baru berhasil dibuat.' });
      await refreshAfterAccountChange();
    } catch (requestError) {
      setAccountFeedback({ type: 'error', message: requestError.message });
    }
  }

  if (authLoading) {
    return <main className="dashboard-shell"><div className="empty-state">Memeriksa sesi...</div></main>;
  }

  const admin = user?.role === 'admin';
  const regionSensorCount = Math.max(sensors.length, Number(selectedSummary?.sensorCount) || 0);
  const activePercentage = regionSensorCount ? (activeSensorCount / regionSensorCount) * 100 : 0;
  const dashboardPath = `/dashboard/${adminOnly ? 'admin' : 'user'}?wilayah=${encodeURIComponent(region)}`;
  return (
    <>
    <div className="dashboard-shell">
      <header className="dashboard-header">
        <Link className="brand" to="/"><BrandMark /><span>SensorTE2</span></Link>
        <button
          className="menu-toggle"
          type="button"
          aria-label="Buka menu"
          aria-controls="dashboard-sidebar"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <MenuIcon />
        </button>
      </header>

      <main>
        <section className="hero" aria-labelledby="dashboard-title">
          <div className="hero-copy">
            <p className="eyebrow">{adminOnly ? 'Dashboard Administrator · Akses Luas' : 'Dashboard User · Akses Terbatas'}</p>
            <h1 id="dashboard-title">Monitoring Sensor <span>{region}</span></h1>
            <p className="hero-sub">{adminOnly
              ? 'Pantau kondisi sensor dan kelola sistem monitoring seluruh kecamatan Balikpapan.'
              : 'Pantau pembacaan terbaru, grafik perkembangan, dan riwayat sensor di wilayah terpilih.'}</p>
            <div className="live-chip">
              <span className={`connection-dot ${connected ? 'is-online' : error ? 'is-error' : ''}`} />
              <span>{connected ? 'Terhubung' : error ? 'Koneksi terputus' : 'Menghubungkan...'}</span>
              <span className="meta-separator">·</span>
              <span>Diperbarui {updatedAt || '—'}</span>
            </div>
          </div>
          <div className="hero-stats">
            <div className="hero-ring-wrap">
              <div className="hero-ring" style={{ '--progress': `${activePercentage}%` }}>
                <div className="hero-ring-inner">
                  <strong>{activeSensorCount}</strong>
                  <span>dari {regionSensorCount}</span>
                </div>
              </div>
              <span className="hero-ring-label">Sensor aktif</span>
            </div>
            <div className="stat-grid" aria-label="Ringkasan status sensor">
              <div className="stat-tile"><span>Sensor terdata</span><strong>{regionSensorCount}</strong></div>
              <div className="stat-tile offline"><span>Tidak aktif</span><strong>{Math.max(0, regionSensorCount - activeSensorCount)}</strong></div>
              <div className="stat-tile warning"><span>Waspada</span><strong>{statusCounts.warning}</strong></div>
              <div className="stat-tile danger"><span>Bahaya</span><strong>{statusCounts.danger}</strong></div>
            </div>
          </div>
          <svg className="hero-wave" viewBox="0 0 1200 90" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 50 C220 10 390 20 590 48 S970 85 1200 34 V90 H0 Z" fill="rgba(226,238,243,.14)" />
            <path d="M0 64 C200 26 430 35 640 60 S1010 94 1200 53 V90 H0 Z" fill="rgba(242,177,52,.1)" />
          </svg>
        </section>

        <div className={`access-banner ${adminOnly ? 'admin' : 'user'}`} role="note">
          <span><strong>{adminOnly ? 'Mode Administrator (Akses Luas):' : 'Mode User (Akses Terbatas):'}</strong> {adminOnly
            ? 'Anda dapat mengelola akun, membuka kunci anti brute force, melihat audit log keamanan, menghapus rekaman sensor, serta mengunduh laporan CSV.'
            : 'Anda dapat melihat status sensor, grafik, dan riwayat pembacaan. Ekspor CSV dan pengelolaan akun hanya tersedia pada Dashboard Admin.'}</span>
        </div>

        {adminOnly && (
          <div className="admin-nav-tabs" role="tablist" aria-label="Workspace Administrator">
            {[
              ['monitoring', 'Monitoring & Data Sensor'],
              ['accounts', 'Tinjau & Kelola Akun'],
              ['security', 'Keamanan & Anti Brute Force']
            ].map(([value, label]) => (
              <button className="admin-nav-tab" type="button" role="tab" aria-selected={adminTab === value} key={value} onClick={() => setAdminTab(value)}>{label}</button>
            ))}
          </div>
        )}

        {(!adminOnly || adminTab === 'monitoring') && (
          <>
            <div className="threshold-notice" role="note"><strong>Ambang mengikuti firmware ESP32.</strong> Suhu &gt;32°C waspada, &gt;35°C bahaya; gas/asap MQ-2 &gt;100 waspada, &gt;300 bahaya pada skala 0–500; debu PM2.5 &gt;55 µg/m³ waspada, &gt;150 µg/m³ bahaya. Kelembapan ditampilkan tanpa memengaruhi status alarm.</div>
            {adminOnly && (
              <div className="download-actions">
                <a className="download-link" href={`/api/download?wilayah=${encodeURIComponent(region)}`}>Unduh CSV Kecamatan</a>
                <a className="download-link" href="/api/download?wilayah=all">Unduh Semua Wilayah</a>
              </div>
            )}
            <section aria-labelledby="regions-title">
              <div className="section-heading">
                <div><p className="section-kicker">{adminOnly ? 'Ringkasan 6 Kecamatan' : 'Pilih Kecamatan'}</p><h2 id="regions-title">Wilayah pemantauan</h2></div>
              </div>
              <p className="groups-hint">Pilih kartu wilayah untuk melihat pembacaan sensor dan grafik secara terperinci.</p>
              <div className="group-grid">
                {summaries.map((item) => {
                  const sensorStatuses = (item.sensors || []).map(overallStatus);
                  const worst = sensorStatuses.length
                    ? sensorStatuses.reduce((current, value) => STATUS[value].priority > STATUS[current].priority ? value : current, 'safe')
                    : 'neutral';
                  const primarySensor = item.sensors?.[0];
                  const regionIndex = REGIONS.indexOf(item.wilayah);
                  return (
                    <button
                      className={`group-card ${region === item.wilayah ? 'is-selected' : ''}`}
                      data-state={item.sensors?.length ? 'active' : 'empty'}
                      data-status={worst}
                      key={item.wilayah}
                      type="button"
                      onClick={() => chooseRegion(item.wilayah)}
                    >
                      <div className="group-head">
                        <div>
                          <span className="group-label">Wilayah {String(regionIndex + 1).padStart(2, '0')}</span>
                          <h3>{item.wilayah}</h3>
                        </div>
                        <span className={`status-pill ${worst}`}>{item.sensors?.length ? STATUS[worst].label : 'Belum ada data'}</span>
                      </div>
                      <div className="metric-tiles">
                        {Object.entries(METRICS).map(([key, details]) => {
                          const rawValue = primarySensor?.[key];
                          const status = classify(key, rawValue);
                          const numericValue = Number(rawValue);
                          const progress = Number.isFinite(numericValue) ? Math.max(0, Math.min(100, (numericValue / details.scale) * 100)) : 0;
                          return (
                            <div className="metric-tile" data-status={status} key={key}>
                              <span>{details.label.replace(' (MQ-2)', '').replace('Debu ', '')}</span>
                              <strong>{formatValue(rawValue, key === 'suhu' || key === 'kelembapan' ? 1 : 0)}</strong>
                              <span className="metric-track"><span style={{ width: `${progress}%` }} /></span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="group-meta">
                        <span>{item.sensorCount || item.sensors?.length || 0} sensor</span>
                        <span>{Number(item.totalRecords || 0).toLocaleString('id-ID')} rekaman</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section id="region-panel">
              <div className="region-summary">
                <div><p className="section-kicker">Kecamatan Terpilih</p><h2>{region}</h2></div>
                <div className="status-counts" aria-live="polite">
                  {['safe', 'warning', 'danger'].map((status) => <span className={`count-pill ${status}`} key={status}>{STATUS[status].label}: {statusCounts[status]}</span>)}
                  {statusCounts.neutral > 0 && <span className="count-pill neutral">Data tidak lengkap: {statusCounts.neutral}</span>}
                </div>
              </div>
              {error && <div className="dashboard-error" role="alert">{error}</div>}
              <section className="sensor-section" aria-labelledby="sensor-title">
                <div className="section-heading compact"><div><p className="section-kicker">Pembacaan terkini</p><h2 id="sensor-title">Parameter sensor</h2></div></div>
                <div className="sensor-grid" aria-live="polite" aria-busy={loading}>
                  <SensorCards sensors={sensors} region={region} busy={loading} />
                </div>
              </section>
              <section className="chart-section" aria-labelledby="chart-title">
                <div className="section-heading compact chart-heading">
                  <div><p className="section-kicker">Perkembangan data</p><h2 id="chart-title">Grafik sensor</h2></div>
                  <label className="metric-select-label" htmlFor="chart-metric">Parameter
                    <select id="chart-metric" value={metric} onChange={(event) => setMetric(event.target.value)}>
                      {Object.entries(METRICS).map(([key, details]) => <option value={key} key={key}>{details.label}</option>)}
                    </select>
                  </label>
                </div>
                <HistoryChart records={records} metric={metric} />
              </section>
              <section className="history-section" aria-labelledby="history-title">
                <div className="section-heading compact">
                  <div><p className="section-kicker">Semua rekaman</p><h2 id="history-title">{adminOnly ? 'Riwayat & Pemeliharaan Data' : 'Riwayat sensor'}</h2></div>
                  <span className="record-count">{records.length.toLocaleString('id-ID')} rekaman</span>
                </div>
                <div className="table-card">
                  <div className="table-scroll">
                    <table>
                      <thead><tr><th>Waktu</th><th>Sensor</th><th>Suhu (°C)</th><th>Kelembapan (%)</th><th>Gas/Asap (0–500)</th><th>PM2.5 (µg/m³)</th><th>Status</th>{adminOnly && <th>Aksi Admin</th>}</tr></thead>
                      <tbody>
                        {!visibleRecords.length
                          ? <tr><td className="table-empty" colSpan={adminOnly ? 8 : 7}>Belum ada riwayat untuk {region}.</td></tr>
                          : visibleRecords.map((record) => {
                            const status = overallStatus(record);
                            return (
                              <tr key={record.id}>
                                <td>{formatDate(record.waktu, { seconds: true })}</td><td>{record.sensor_id || '—'}</td>
                                <td>{formatValue(record.suhu, 1)}</td><td>{formatValue(record.kelembapan, 1)}</td>
                                <td>{formatValue(record.asap, 0)}</td><td>{formatValue(record.udara, 0)}</td>
                                <td><StatusBadge status={status} className="table-status" /></td>
                                {adminOnly && <td><button className="btn-sm danger" type="button" onClick={() => deleteSensor(record.id)}>Hapus</button></td>}
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                  <div className="table-pagination">
                    <span>Halaman {currentPage + 1} dari {totalPages}</span>
                    <div>
                      <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Sebelumnya</button>
                      <button type="button" disabled={currentPage >= totalPages - 1} onClick={() => setPage(currentPage + 1)}>Berikutnya</button>
                    </div>
                  </div>
                </div>
              </section>
            </section>
          </>
        )}

        {adminOnly && adminTab === 'accounts' && (
          <section className="admin-panel">
            {accountFeedback && <div className={`admin-feedback ${accountFeedback.type}`} role="status">{accountFeedback.message}</div>}
            <div className="admin-stats-grid">
              {[
                ['Total Akun', users.length],
                ['Administrator', users.filter((item) => item.role === 'admin').length],
                ['User Terbatas', users.filter((item) => item.role !== 'admin').length],
                ['Ditangguhkan / Terkunci', users.filter((item) => item.status !== 'active' || item.isLocked).length]
              ].map(([label, value]) => <div className="admin-stat-card" key={label}><div className="admin-stat-label">{label}</div><div className="admin-stat-value">{value}</div></div>)}
            </div>
            <div className="admin-card">
              <h3>Tambah Akun Baru</h3>
              <p className="admin-card-sub">Buat akun baru untuk operator kecamatan atau pengelola sistem. Password disimpan menggunakan bcrypt.</p>
              <form className="form-grid" onSubmit={createUser}>
                <div className="form-field"><label htmlFor="new-user-nama">Username</label><input id="new-user-nama" name="nama" type="text" placeholder="contoh: operator_timur" minLength="3" maxLength="50" required /></div>
                <div className="form-field"><label htmlFor="new-user-password">Password</label><input id="new-user-password" name="password" type="password" placeholder="Minimal 6 karakter" minLength="6" required /></div>
                <div className="form-field"><label htmlFor="new-user-role">Peran</label><select id="new-user-role" name="role"><option value="user">User / Pengguna (Terbatas)</option><option value="admin">Admin / Owner (Luas)</option></select></div>
                <div className="form-field"><label htmlFor="new-user-status">Status awal</label><select id="new-user-status" name="status"><option value="active">Aktif (Acc)</option><option value="pending">Menunggu (Pending)</option><option value="suspended">Ditolak / Ditangguhkan</option></select></div>
                <button className="btn-primary" type="submit">Buat Akun</button>
              </form>
            </div>
            <div className="admin-card">
              <div className="section-heading compact"><div><h3>Peninjauan Akun Terdaftar</h3><p className="admin-card-sub">Tinjau peran, status aktif, riwayat login terakhir, dan penguncian akun.</p></div><button className="btn-sm" type="button" disabled={adminBusy} onClick={refreshAdminData}>Muat ulang</button></div>
              <div className="table-scroll"><table>
                <thead><tr><th>Nama Pengguna</th><th>Peran</th><th>Status Akun</th><th>Brute Force Lock</th><th>Login Terakhir</th><th>Aksi Peninjauan</th></tr></thead>
                <tbody>{users.length ? users.map((item) => {
                  const name = item.username || item.nama;
                  const isSelf = name?.toLowerCase() === (user?.username || user?.nama || '').toLowerCase();
                  return <tr key={name}>
                    <td><strong>{name}</strong>{item.nama && item.nama !== name ? ` · ${item.nama}` : ''}{isSelf ? ' (Anda)' : ''}</td>
                    <td><span className={`badge-pill ${item.role}`}>{item.role === 'admin' ? 'Admin' : 'User'}</span></td>
                    <td><span className={`badge-pill ${item.status}`}>{item.status === 'active' ? 'Aktif (Acc)' : item.status === 'pending' ? 'Pending' : 'Ditolak (Reject)'}</span></td>
                    <td><span className={`badge-pill ${item.isLocked ? 'locked' : 'active'}`}>{item.isLocked ? 'Terkunci' : 'Normal'}</span></td>
                    <td>{formatDate(item.last_login_at)}</td>
                    <td><div className="inline-actions">
                      <button className="btn-sm" type="button" disabled={isSelf} onClick={() => changeUser(name, { role: item.role === 'admin' ? 'user' : 'admin' })}>{item.role === 'admin' ? 'Jadikan User' : 'Jadikan Admin'}</button>
                      {item.status !== 'active' && <button className="btn-sm success" type="button" disabled={isSelf} onClick={() => changeUser(name, { status: 'active' })}>{item.status === 'pending' ? 'Setujui (Acc)' : 'Aktifkan'}</button>}
                      {item.status !== 'suspended' && <button className="btn-sm warning" type="button" disabled={isSelf} onClick={() => changeUser(name, { status: 'suspended' })}>{item.status === 'pending' ? 'Tolak' : 'Tangguhkan'}</button>}
                      {item.isLocked && <button className="btn-sm success" type="button" onClick={() => unlockAccount(name)}>Buka Kunci</button>}
                      <button className="btn-sm danger" type="button" disabled={isSelf} onClick={() => removeUser(name)}>Hapus</button>
                    </div></td>
                  </tr>;
                }) : <tr><td className="table-empty" colSpan="6">Belum ada akun terdaftar.</td></tr>}</tbody>
              </table></div>
            </div>
          </section>
        )}

        {adminOnly && adminTab === 'security' && (
          <section className="admin-panel">
            {securityFeedback && <div className={`admin-feedback ${securityFeedback.type}`} role="status">{securityFeedback.message}</div>}
            <div className="admin-card">
              <div className="section-heading compact"><div><h3>Daftar Blokir Anti Brute Force Aktif</h3><p className="admin-card-sub">IP atau kombinasi IP+akun yang sedang dikunci sementara.</p></div><button className="btn-sm" type="button" disabled={adminBusy} onClick={refreshAdminData}>Muat ulang</button></div>
              <div className="table-scroll"><table>
                <thead><tr><th>Jenis Blokir</th><th>IP</th><th>Akun</th><th>Sisa Waktu</th><th>Jumlah Lock</th><th>Aksi</th></tr></thead>
                <tbody>{locks.length ? locks.map((lock) => <tr key={lock.key}>
                  <td>{lock.scope === 'ip' ? 'IP Rate Limit' : 'Akun + IP'}</td><td>{lock.ip}</td><td>{lock.username || 'Semua akun'}</td>
                  <td>{lock.retryAfterSeconds} detik</td><td>{lock.lockCount}x</td>
                  <td><button className="btn-sm success" type="button" onClick={() => unlockSecurityLock(lock.key)}>Buka Kunci</button></td>
                </tr>) : <tr><td className="table-empty" colSpan="6">Tidak ada IP atau akun yang sedang diblokir saat ini.</td></tr>}</tbody>
              </table></div>
            </div>
            <div className="admin-card">
              <h3>Log Aktivitas Keamanan</h3>
              <p className="admin-card-sub">Catatan terbaru mengenai aktivitas login dan perubahan akun.</p>
              <div className="table-scroll"><table>
                <thead><tr><th>Waktu</th><th>Peristiwa</th><th>Pengguna</th><th>IP</th><th>Detail</th></tr></thead>
                <tbody>{logs.length ? logs.map((log, index) => <tr key={`${log.created_at}-${log.event_type}-${index}`}><td>{formatDate(log.created_at)}</td><td>{log.event_type}</td><td>{log.username || '—'}</td><td>{log.ip || '—'}</td><td>{log.detail || '—'}</td></tr>) : <tr><td className="table-empty" colSpan="5">Belum ada catatan aktivitas keamanan.</td></tr>}</tbody>
              </table></div>
            </div>
          </section>
        )}
      </main>

      <footer className="site-footer"><span>SensorTE2</span><span>Monitoring sensor Kota Balikpapan</span></footer>
    </div>
    <button
      className="sidebar-backdrop"
      type="button"
      aria-label="Tutup menu"
      aria-hidden={!menuOpen}
      tabIndex={menuOpen ? 0 : -1}
      onClick={() => setMenuOpen(false)}
    />
    <aside
      id="dashboard-sidebar"
      className="sidebar"
      aria-label="Menu dashboard"
      aria-hidden={!menuOpen}
      inert={!menuOpen}
    >
      <div className="sidebar-header">
        <div className="sidebar-user">
          <span className="sidebar-avatar">{(user?.nama || user?.username || 'P').slice(0, 1).toUpperCase()}</span>
          <span className="sidebar-user-copy">
            <strong>{user?.nama || user?.username || 'Pengguna'}</strong>
            <span className={`role-badge ${admin ? 'admin' : 'user'}`}>{admin ? 'Administrator' : 'Pengguna'}</span>
          </span>
        </div>
        <button className="sidebar-close" type="button" aria-label="Tutup menu" onClick={() => setMenuOpen(false)}>
          <CloseIcon />
        </button>
      </div>
      <p className="nav-label">Halaman</p>
      <nav className="sidebar-nav">
        <Link className="nav-link" to="/" onClick={() => setMenuOpen(false)}><NavigationIcon name="home" />Beranda</Link>
        <Link className="nav-link active" to={dashboardPath} onClick={() => setMenuOpen(false)}><NavigationIcon name="dashboard" />Dashboard</Link>
        <Link className="nav-link" to="/portofolio" onClick={() => setMenuOpen(false)}><NavigationIcon name="portfolio" />Portofolio</Link>
        {admin && (
          <Link
            className="nav-link"
            to={`/dashboard/${adminOnly ? 'user' : 'admin'}?wilayah=${encodeURIComponent(region)}`}
            onClick={() => setMenuOpen(false)}
          >
            <NavigationIcon name="dashboard" />{adminOnly ? 'Tampilan User' : 'Panel Admin'}
          </Link>
        )}
      </nav>
      <p className="nav-label">Kecamatan</p>
      <div className="dashboard-region-links">
        {REGIONS.map((name) => (
          <Link
            className={`submenu-link ${region === name ? 'active' : ''}`}
            to={`/dashboard/${adminOnly ? 'admin' : 'user'}?wilayah=${encodeURIComponent(name)}`}
            key={name}
            onClick={() => setMenuOpen(false)}
          >
            <span>{name}</span><span className="submenu-dot" aria-hidden="true" />
          </Link>
        ))}
      </div>
      <div className="sidebar-footer">
        <button className="logout-button" type="button" onClick={logout}>Keluar dari akun <span aria-hidden="true">→</span></button>
      </div>
    </aside>
    </>
  );
}

export default Dashboard;
