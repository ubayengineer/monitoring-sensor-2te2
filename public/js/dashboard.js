const KELOMPOK_LIST = [
  'Balikpapan Utara 1',
  'Balikpapan Utara 2',
  'Balikpapan Selatan',
  'Balikpapan Tengah',
  'Balikpapan Barat',
  'Balikpapan Kota 1',
  'Balikpapan Kota 2'
];

const metricOrder = ['suhu', 'kelembapan', 'asap', 'udara'];

const metricRules = {
  suhu: {
    label: 'Suhu',
    unit: '°C',
    scale: 45,
    color: '#d2453d',
    lowSafe: 18,
    highSafe: 30,
    lowWarning: 16,
    highWarning: 35
  },
  kelembapan: {
    label: 'Kelembapan',
    unit: '%',
    scale: 100,
    color: '#0b5c7a',
    lowSafe: 40,
    highSafe: 80,
    lowWarning: 30,
    highWarning: 90
  },
  asap: {
    label: 'Asap',
    unit: 'raw',
    scale: 500,
    color: '#c27f0a',
    safeMax: 100,
    warningMax: 300
  },
  udara: {
    label: 'Kualitas Udara',
    unit: 'µg/m³',
    scale: 500,
    color: '#1f8a6b',
    safeMax: 100,
    warningMax: 300
  }
};

const statusInfo = {
  safe: { label: 'Aman', color: '#1f8a6b', priority: 0 },
  warning: { label: 'Waspada', color: '#c27f0a', priority: 1 },
  danger: { label: 'Bahaya', color: '#d2453d', priority: 2 },
  neutral: { label: 'Data tidak lengkap', color: '#7b8e99', priority: -1 }
};

const pageSize = 25;

const menuOpenButton = document.getElementById('menu-open');
const menuCloseButton = document.getElementById('menu-close');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');

const userBadge = document.getElementById('user-badge');
const userAvatar = document.getElementById('user-avatar');
const groupButtons = Array.from(document.querySelectorAll('#region-buttons .region-tab'));
const selectedRegionEl = document.getElementById('selected-region');
const ringSummaryGrid = document.getElementById('ring-summary-grid');
const sensorGrid = document.getElementById('sensor-grid');
const historyBody = document.getElementById('history-body');
const dashboardError = document.getElementById('dashboard-error');
const connectionDot = document.querySelector('.connection-dot');
const connectionLabel = document.getElementById('connection-label');
const lastUpdated = document.getElementById('last-updated');
const downloadLink = document.getElementById('download-link');
const chartWrap = document.getElementById('chart-wrap');
const chartCanvas = document.getElementById('history-chart');
const chartEmpty = document.getElementById('chart-empty');
const chartLegend = document.getElementById('chart-legend');
const chartMetric = document.getElementById('chart-metric');
const pageLabel = document.getElementById('page-label');
const previousPageButton = document.getElementById('previous-page');
const nextPageButton = document.getElementById('next-page');
const logoutButton = document.getElementById('logout-button');

let activeSelection = 'ALL'; // 'ALL' atau salah satu nama kelompok di KELOMPOK_LIST
let latestSensors = [];
let historyRecords = [];
let historyPage = 0;
let requestVersion = 0;
let lastHistoryReload = 0;

function setMenuOpen(isOpen) {
  if (!menuOpenButton || !menuCloseButton || !sidebar || !sidebarBackdrop) return;
  document.body.classList.toggle('menu-open', isOpen);
  menuOpenButton.setAttribute('aria-expanded', String(isOpen));
  sidebar.setAttribute('aria-hidden', String(!isOpen));
  sidebar.inert = !isOpen;
  if (isOpen) menuCloseButton.focus();
  else menuOpenButton.focus();
}

if (menuOpenButton && menuCloseButton && sidebar && sidebarBackdrop) {
  menuOpenButton.addEventListener('click', () => setMenuOpen(true));
  menuCloseButton.addEventListener('click', () => setMenuOpen(false));
  sidebarBackdrop.addEventListener('click', () => setMenuOpen(false));
  sidebar.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setMenuOpen(false));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('menu-open')) {
      setMenuOpen(false);
    }
  });
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const cleaned = String(value).replace(',', '.').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function formatValue(value, digits = 1) {
  const num = toFiniteNumber(value);
  if (num === null) return '—';
  return num.toLocaleString('id-ID', {
    minimumFractionDigits: digits > 0 && Math.abs(num % 1) > 0 ? Math.min(digits, 1) : 0,
    maximumFractionDigits: digits
  });
}

function parseSqlDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const str = String(value).trim();
  if (!str) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)
    ? str.replace(' ', 'T')
    : str;
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed;

  const fallback = new Date(str);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

function formatDate(value) {
  const date = parseSqlDate(value);
  if (!date) return value ? String(value) : 'Waktu tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(date);
}

function classifyMetric(metric, rawValue) {
  const value = toFiniteNumber(rawValue);
  if (value === null) return 'neutral';

  if (metric === 'suhu' || metric === 'kelembapan') {
    const rule = metricRules[metric];
    if (value >= rule.lowSafe && value <= rule.highSafe) return 'safe';
    if (value >= rule.lowWarning && value <= rule.highWarning) return 'warning';
    return 'danger';
  }

  const rule = metricRules[metric];
  if (value <= rule.safeMax) return 'safe';
  if (value <= rule.warningMax) return 'warning';
  return 'danger';
}

function getOverallStatus(record) {
  const statuses = metricOrder.map((metric) => classifyMetric(metric, record[metric]));
  const knownStatuses = statuses.filter((s) => s !== 'neutral');
  if (!knownStatuses.length) return 'neutral';
  return knownStatuses.reduce(
    (worst, st) => (statusInfo[st].priority > statusInfo[worst].priority ? st : worst),
    'safe'
  );
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function createStatusPill(status) {
  return makeElement('span', `status-pill ${status}`, statusInfo[status].label);
}

function computePercent(metric, value) {
  const rule = metricRules[metric];
  const numeric = toFiniteNumber(value);
  if (numeric === null) return 0;
  return Math.max(0, Math.min(100, (numeric / rule.scale) * 100));
}

function createGauge(metric, value) {
  const rule = metricRules[metric];
  const status = classifyMetric(metric, value);
  const percent = computePercent(metric, value);
  const gauge = makeElement('div', 'gauge');
  const ring = makeElement('div', 'gauge-ring');
  const inner = makeElement('div', 'gauge-inner');
  const pctText = makeElement('span', 'gauge-value', `${Math.round(percent)}%`);
  const rawText = makeElement(
    'span',
    'gauge-sub',
    toFiniteNumber(value) === null ? '—' : `${formatValue(value, metric === 'suhu' || metric === 'kelembapan' ? 1 : 0)} ${rule.unit}`
  );
  const label = makeElement('span', 'gauge-label', rule.label);
  const statusLabel = makeElement('span', `gauge-status ${status}`, statusInfo[status].label);

  ring.style.setProperty('--progress', `${percent}%`);
  ring.style.setProperty('--gauge-color', statusInfo[status].color);
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', `${rule.label}: ${Math.round(percent)}%, status ${statusInfo[status].label}`);

  inner.append(pctText, rawText);
  ring.appendChild(inner);
  gauge.append(ring, label, statusLabel);
  return gauge;
}

function renderRingSummary(sensors) {
  ringSummaryGrid.replaceChildren();

  metricOrder.forEach((metric) => {
    const rule = metricRules[metric];
    const validVals = sensors
      .map((item) => toFiniteNumber(item[metric]))
      .filter((num) => num !== null);

    const avgRaw = validVals.length
      ? validVals.reduce((acc, cur) => acc + cur, 0) / validVals.length
      : null;

    const pct = avgRaw === null ? 0 : computePercent(metric, avgRaw);
    const status = avgRaw === null ? 'neutral' : classifyMetric(metric, avgRaw);

    const card = makeElement('article', 'ring-summary-card');
    const ring = makeElement('div', 'gauge-ring large');
    const inner = makeElement('div', 'gauge-inner large');
    const pctText = makeElement('span', 'gauge-value large', `${Math.round(pct)}%`);
    const rawText = makeElement(
      'span',
      'gauge-sub',
      avgRaw === null ? '—' : `${formatValue(avgRaw, metric === 'suhu' || metric === 'kelembapan' ? 1 : 0)} ${rule.unit}`
    );
    const title = makeElement('div', 'ring-summary-title', `Rata-rata ${rule.label}`);
    const statusPill = createStatusPill(status);

    ring.style.setProperty('--progress', `${pct}%`);
    ring.style.setProperty('--gauge-color', statusInfo[status].color);

    inner.append(pctText, rawText);
    ring.appendChild(inner);
    card.append(ring, title, statusPill);
    ringSummaryGrid.appendChild(card);
  });
}

function renderCounts(sensors) {
  const counts = { safe: 0, warning: 0, danger: 0, neutral: 0 };
  sensors.forEach((sensor) => { counts[getOverallStatus(sensor)] += 1; });

  const container = document.getElementById('status-counts');
  container.replaceChildren();
  ['safe', 'warning', 'danger'].forEach((status) => {
    container.appendChild(makeElement('span', `count-pill ${status}`, `${statusInfo[status].label}: ${counts[status]}`));
  });
  if (counts.neutral) {
    container.appendChild(makeElement('span', 'count-pill neutral', `Data tidak lengkap: ${counts.neutral}`));
  }
}

function renderSensors(sensors) {
  sensorGrid.replaceChildren();
  sensorGrid.setAttribute('aria-busy', 'false');
  renderRingSummary(sensors);
  renderCounts(sensors);

  if (!sensors.length) {
    const label = activeSelection === 'ALL' ? 'Semua Kelompok' : activeSelection;
    sensorGrid.appendChild(makeElement(
      'div',
      'empty-state',
      `Belum ada data sensor untuk ${label}.`
    ));
    return;
  }

  sensors.forEach((sensor) => {
    const card = makeElement('article', 'sensor-card');
    const header = makeElement('div', 'sensor-card-header');
    const details = makeElement('div');
    const name = makeElement('div', 'sensor-id', `${sensor.wilayah || 'Wilayah'} · ${sensor.sensor_id || 'Sensor'}`);
    const date = makeElement('div', 'sensor-time', `Terakhir dibaca ${formatDate(sensor.waktu)}`);
    const status = getOverallStatus(sensor);
    const gauges = makeElement('div', 'gauge-grid');

    details.append(name, date);
    header.append(details, createStatusPill(status));
    metricOrder.forEach((metric) => gauges.appendChild(createGauge(metric, sensor[metric])));
    card.append(header, gauges);
    sensorGrid.appendChild(card);
  });
}

const MAX_CHART_POINTS = 40;

// Rata-ratakan titik per jendela waktu supaya data banyak sensor tidak zig-zag
function bucketPoints(points, target) {
  if (points.length <= target || target < 2) return points;
  const start = points[0].date.getTime();
  const end = points[points.length - 1].date.getTime();
  const step = (end - start) / target || 1;
  const buckets = new Map();

  points.forEach((pt) => {
    const idx = Math.min(target - 1, Math.floor((pt.date.getTime() - start) / step));
    const b = buckets.get(idx) || { t: 0, v: 0, n: 0 };
    b.t += pt.date.getTime();
    b.v += pt.value;
    b.n += 1;
    buckets.set(idx, b);
  });

  return [...buckets.keys()]
    .sort((a, b) => a - b)
    .map((idx) => {
      const b = buckets.get(idx);
      return { date: new Date(b.t / b.n), value: b.v / b.n };
    });
}

// Penghalusan ringan (1-2-1) agar kurva mengalir seperti gelombang
function smoothValues(points) {
  if (points.length < 3) return points;
  return points.map((pt, i) => {
    const prev = points[Math.max(0, i - 1)].value;
    const next = points[Math.min(points.length - 1, i + 1)].value;
    return { date: pt.date, value: (prev + 2 * pt.value + next) / 4 };
  });
}

function buildTrendSeries(records, mode) {
  const metricsToPlot = mode === 'all' ? metricOrder : [mode];
  const sensorCount = Math.max(1, new Set(records.map((r) => r.sensor_id || r.wilayah)).size);

  return metricsToPlot.map((metric) => {
    const rule = metricRules[metric];
    const raw = records
      .map((record) => ({
        date: parseSqlDate(record.waktu),
        value: toFiniteNumber(record[metric])
      }))
      .filter((pt) => pt.date !== null && pt.value !== null)
      .sort((a, b) => a.date - b.date);

    const target = Math.min(MAX_CHART_POINTS, Math.max(2, Math.ceil(raw.length / sensorCount)));

    return {
      key: metric,
      label: `${rule.label} (${rule.unit})`,
      color: rule.color,
      points: smoothValues(bucketPoints(raw, target))
    };
  });
}

function renderChart() {
  if (!chartCanvas || !chartWrap) return;

  const mode = chartMetric.value;
  const isAll = mode === 'all';
  const seriesList = buildTrendSeries(historyRecords, mode).filter((item) => item.points.length > 0);
  const context = chartCanvas.getContext('2d');
  if (!context) return;

  const rect = chartWrap.getBoundingClientRect();
  const width = Math.max(Math.floor(rect.width || chartWrap.clientWidth || 600), 300);
  const height = Math.max(Math.floor(rect.height || chartWrap.clientHeight || 280), 220);
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  chartCanvas.width = Math.round(width * ratio);
  chartCanvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  chartLegend.replaceChildren();

  const hasData = seriesList.length > 0;
  chartEmpty.hidden = hasData;
  chartCanvas.style.display = hasData ? 'block' : 'none';
  if (!hasData) return;

  const preparedSeries = seriesList.map((series) => {
    if (series.points.length === 1) {
      const only = series.points[0];
      return { ...series, points: [{ date: new Date(only.date.getTime() - 5 * 60 * 1000), value: only.value }, only] };
    }
    return series;
  });

  // Rentang nilai: satu skala bersama (1 parameter) atau skala relatif per parameter (semua)
  const rangeOf = (values) => {
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = Math.max((hi - lo) * 0.18, 0.5);
    return { lo: lo - pad, hi: hi + pad };
  };

  const sharedRange = rangeOf(preparedSeries.flatMap((s) => s.points.map((pt) => pt.value)));
  preparedSeries.forEach((s) => {
    s.range = isAll ? rangeOf(s.points.map((pt) => pt.value)) : sharedRange;
  });

  const allTimes = preparedSeries.flatMap((s) => s.points.map((pt) => pt.date.getTime()));
  let firstTime = Math.min(...allTimes);
  let lastTime = Math.max(...allTimes);
  if (firstTime === lastTime) {
    firstTime -= 60000;
    lastTime += 60000;
  }

  const margin = { top: 18, right: 22, bottom: 38, left: isAll ? 46 : 54 };
  const plotWidth = Math.max(width - margin.left - margin.right, 100);
  const plotHeight = Math.max(height - margin.top - margin.bottom, 100);
  const plotBottom = margin.top + plotHeight;

  const xPos = (date) => margin.left + ((date.getTime() - firstTime) / (lastTime - firstTime)) * plotWidth;
  const yPos = (val, range) => margin.top + ((range.hi - val) / (range.hi - range.lo)) * plotHeight;
  const clampY = (y) => Math.max(margin.top, Math.min(plotBottom, y));

  // Grid + label sumbu Y
  context.font = '11px system-ui, -apple-system, sans-serif';
  context.textBaseline = 'middle';
  for (let i = 0; i <= 4; i += 1) {
    const y = margin.top + (plotHeight * i) / 4;
    context.strokeStyle = '#e4ecf0';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(margin.left, y);
    context.lineTo(width - margin.right, y);
    context.stroke();

    context.fillStyle = '#5d7280';
    context.textAlign = 'right';
    if (isAll) {
      if (i === 0) context.fillText('Tinggi', margin.left - 8, y);
      if (i === 4) context.fillText('Rendah', margin.left - 8, y);
    } else {
      context.fillText(formatValue(sharedRange.hi - ((sharedRange.hi - sharedRange.lo) * i) / 4, 1), margin.left - 8, y);
    }
  }

  // Kurva gelombang (Catmull-Rom -> Bezier), kontrol Y dibatasi agar tidak keluar area plot
  const drawWavePath = (pts, range) => {
    context.moveTo(xPos(pts[0].date), yPos(pts[0].value, range));
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;

      const x1 = xPos(p1.date);
      const y1 = yPos(p1.value, range);
      const x2 = xPos(p2.date);
      const y2 = yPos(p2.value, range);

      const cp1x = x1 + (x2 - xPos(p0.date)) / 6;
      const cp1y = clampY(y1 + (y2 - yPos(p0.value, range)) / 6);
      const cp2x = x2 - (xPos(p3.date) - x1) / 6;
      const cp2y = clampY(y2 - (yPos(p3.value, range) - y1) / 6);

      context.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x2, y2);
    }
  };

  preparedSeries.forEach((series) => {
    const pts = series.points;
    const showDots = pts.length <= 24;

    const grad = context.createLinearGradient(0, margin.top, 0, plotBottom);
    grad.addColorStop(0, `${series.color}${isAll ? '1a' : '33'}`);
    grad.addColorStop(1, `${series.color}02`);

    context.save();
    context.beginPath();
    drawWavePath(pts, series.range);
    context.lineTo(xPos(pts[pts.length - 1].date), plotBottom);
    context.lineTo(xPos(pts[0].date), plotBottom);
    context.closePath();
    context.fillStyle = grad;
    context.fill();
    context.restore();

    context.strokeStyle = series.color;
    context.fillStyle = series.color;
    context.lineWidth = 2.6;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.beginPath();
    drawWavePath(pts, series.range);
    context.stroke();

    pts.forEach((pt, idx) => {
      const isLast = idx === pts.length - 1;
      if (!showDots && !isLast) return;
      const cx = xPos(pt.date);
      const cy = yPos(pt.value, series.range);

      context.beginPath();
      context.arc(cx, cy, isLast ? 4.6 : 2.8, 0, Math.PI * 2);
      context.fill();

      if (isLast) {
        context.strokeStyle = '#ffffff';
        context.lineWidth = 1.8;
        context.stroke();
        context.strokeStyle = series.color;
        context.lineWidth = 2.6;
      }
    });

    const legend = makeElement('span', 'legend-item');
    const swatch = makeElement('span', 'legend-swatch');
    swatch.style.backgroundColor = series.color;
    legend.append(swatch, document.createTextNode(series.label));
    chartLegend.appendChild(legend);
  });

  if (isAll) {
    chartLegend.appendChild(makeElement('span', 'legend-note', 'Skala relatif per parameter'));
  }

  // Label sumbu X
  context.fillStyle = '#5d7280';
  context.textAlign = 'center';
  context.textBaseline = 'top';
  const ticks = 5;
  for (let t = 0; t < ticks; t += 1) {
    const time = firstTime + ((lastTime - firstTime) * t) / (ticks - 1);
    const d = new Date(time);
    const labelStr = (lastTime - firstTime) > 24 * 60 * 60 * 1000
      ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(d)
      : new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(d);
    context.fillText(labelStr, xPos(d), height - margin.bottom + 12);
  }
}

function appendCell(row, value) {
  row.appendChild(makeElement('td', '', value));
}

function renderHistory() {
  const totalPages = Math.max(1, Math.ceil(historyRecords.length / pageSize));
  historyPage = Math.min(historyPage, totalPages - 1);
  const start = historyPage * pageSize;
  const pageRecords = historyRecords.slice(start, start + pageSize);

  document.getElementById('record-count').textContent =
    `${historyRecords.length.toLocaleString('id-ID')} rekaman`;
  pageLabel.textContent = `Halaman ${historyPage + 1} dari ${totalPages}`;
  previousPageButton.disabled = historyPage === 0;
  nextPageButton.disabled = historyPage >= totalPages - 1;
  historyBody.replaceChildren();

  if (!pageRecords.length) {
    const label = activeSelection === 'ALL' ? 'Semua Kelompok' : activeSelection;
    const row = makeElement('tr');
    const cell = makeElement('td', 'table-empty', `Belum ada riwayat untuk ${label}.`);
    cell.colSpan = 8;
    row.appendChild(cell);
    historyBody.appendChild(row);
    return;
  }

  pageRecords.forEach((record) => {
    const row = makeElement('tr');
    appendCell(row, formatDate(record.waktu));
    appendCell(row, record.wilayah || '—');
    appendCell(row, record.sensor_id || '—');
    appendCell(row, toFiniteNumber(record.suhu) === null ? '—' : `${formatValue(record.suhu, 1)} °C`);
    appendCell(row, toFiniteNumber(record.kelembapan) === null ? '—' : `${formatValue(record.kelembapan, 1)} %`);
    appendCell(row, toFiniteNumber(record.asap) === null ? '—' : `${formatValue(record.asap, 1)} raw`);
    appendCell(row, toFiniteNumber(record.udara) === null ? '—' : `${formatValue(record.udara, 1)} µg/m³`);

    const statusCell = makeElement('td');
    const overallStatus = getOverallStatus(record);
    statusCell.appendChild(makeElement('span', `table-status ${overallStatus}`, statusInfo[overallStatus].label));
    row.appendChild(statusCell);
    historyBody.appendChild(row);
  });
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (response.status === 401) {
    window.location.assign('/login');
    throw new Error('Sesi login berakhir. Silakan login kembali.');
  }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Permintaan gagal (${response.status}).`);
  }
  return response.json();
}

function setConnection(isConnected) {
  connectionDot.classList.toggle('is-online', isConnected);
  connectionDot.classList.toggle('is-error', !isConnected);
  connectionLabel.textContent = isConnected ? 'Terhubung' : 'Koneksi terputus';
}

function getQueryParam() {
  if (activeSelection === 'ALL') {
    return `kelompok=${encodeURIComponent(KELOMPOK_LIST.join(','))}`;
  }
  return `kelompok=${encodeURIComponent(activeSelection)}`;
}

function syncGroupButtons() {
  groupButtons.forEach((btn) => {
    const isSelected = btn.dataset.kelompok === activeSelection;
    btn.classList.toggle('is-selected', isSelected);
    btn.setAttribute('aria-pressed', String(isSelected));
  });
  selectedRegionEl.textContent = activeSelection === 'ALL'
    ? 'Semua Kelompok'
    : activeSelection;
  downloadLink.href = `/api/download?${getQueryParam()}`;
}

const TOAST_DURATION = 10000;
let toastTimer = null;

function getToastStack() {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = makeElement('div', 'toast-stack');
    stack.id = 'toast-stack';
    stack.setAttribute('aria-live', 'polite');
    document.body.appendChild(stack);
  }
  return stack;
}

function dismissToast(toast) {
  if (!toast || !toast.isConnected) return;
  toast.classList.add('is-leaving');
  window.setTimeout(() => toast.remove(), 250);
}

// Popup kondisi wilayah (kanan atas), hilang otomatis 10 detik
function showStatusPopup(sensors) {
  const stack = getToastStack();
  window.clearTimeout(toastTimer);
  stack.replaceChildren();

  const label = activeSelection === 'ALL' ? 'Semua Kelompok' : activeSelection;
  const known = sensors
    .map((sensor) => ({ sensor, status: getOverallStatus(sensor) }))
    .filter((item) => item.status !== 'neutral');

  let overall = 'neutral';
  let headline = 'Belum ada data sensor';
  if (known.length) {
    overall = known.reduce(
      (worst, item) => (statusInfo[item.status].priority > statusInfo[worst].priority ? item.status : worst),
      'safe'
    );
    headline = {
      danger: 'Kondisi BAHAYA',
      warning: 'Kondisi WASPADA',
      safe: 'Kondisi AMAN'
    }[overall];
  }

  const details = [];
  known.forEach(({ sensor }) => {
    metricOrder.forEach((metric) => {
      const st = classifyMetric(metric, sensor[metric]);
      if (st === 'warning' || st === 'danger') {
        const rule = metricRules[metric];
        details.push({
          status: st,
          text: `${sensor.sensor_id || 'Sensor'} · ${rule.label} ${formatValue(sensor[metric], metric === 'asap' || metric === 'udara' ? 0 : 1)} ${rule.unit} (${statusInfo[st].label})`
        });
      }
    });
  });
  details.sort((a, b) => statusInfo[b.status].priority - statusInfo[a.status].priority);

  const toast = makeElement('div', `toast ${overall}`);
  toast.setAttribute('role', overall === 'danger' ? 'alert' : 'status');

  const head = makeElement('div', 'toast-head');
  head.append(makeElement('span', 'toast-icon', overall === 'safe' ? '✓' : overall === 'neutral' ? '?' : '!'));
  const titles = makeElement('div', 'toast-titles');
  titles.append(makeElement('strong', '', headline), makeElement('span', '', label));
  const close = makeElement('button', 'toast-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Tutup notifikasi');
  close.addEventListener('click', () => dismissToast(toast));
  head.append(titles, close);
  toast.appendChild(head);

  const body = makeElement('div', 'toast-body');
  if (overall === 'safe') {
    body.textContent = 'Semua parameter suhu, kelembapan, asap, dan kualitas udara dalam batas aman.';
  } else if (overall === 'neutral') {
    body.textContent = 'Belum ada pembacaan sensor yang dapat dinilai untuk pilihan ini.';
  } else {
    const list = makeElement('ul');
    details.slice(0, 4).forEach((item) => list.appendChild(makeElement('li', item.status, item.text)));
    if (details.length > 4) list.appendChild(makeElement('li', 'more', `+${details.length - 4} parameter lainnya`));
    body.appendChild(list);
  }
  toast.appendChild(body);

  const bar = makeElement('div', 'toast-bar');
  bar.style.animationDuration = `${TOAST_DURATION}ms`;
  toast.appendChild(bar);

  stack.appendChild(toast);
  toastTimer = window.setTimeout(() => dismissToast(toast), TOAST_DURATION);
}

async function loadSelection(notify = false) {
  syncGroupButtons();
  historyPage = 0;
  requestVersion += 1;
  const currentRequest = requestVersion;

  dashboardError.hidden = true;
  sensorGrid.setAttribute('aria-busy', 'true');
  sensorGrid.replaceChildren(makeElement('div', 'empty-state', 'Memuat pembacaan sensor...'));
  historyBody.replaceChildren();

  try {
    const query = getQueryParam();
    const [sensors, records] = await Promise.all([
      fetchJson(`/api/sensor?${query}`),
      fetchJson(`/api/history?${query}`)
    ]);
    if (currentRequest !== requestVersion) return;

    latestSensors = Array.isArray(sensors) ? sensors : [];
    historyRecords = Array.isArray(records) ? records : [];
    renderSensors(latestSensors);
    renderHistory();
    requestAnimationFrame(() => renderChart());
    lastHistoryReload = Date.now();
    setConnection(true);
    if (notify) showStatusPopup(latestSensors);
    lastUpdated.textContent = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date());
  } catch (error) {
    if (currentRequest !== requestVersion) return;
    sensorGrid.setAttribute('aria-busy', 'false');
    sensorGrid.replaceChildren(makeElement('div', 'empty-state', 'Data belum dapat dimuat. Periksa koneksi dan database.'));
    historyBody.replaceChildren();
    renderChart();
    dashboardError.textContent = error.message || 'Terjadi kesalahan saat memuat dashboard.';
    dashboardError.hidden = false;
    setConnection(false);
  }
}

async function refreshLatest() {
  if (document.hidden) return;
  const currentRequest = requestVersion;
  try {
    const query = getQueryParam();
    const sensors = await fetchJson(`/api/sensor?${query}`);
    if (currentRequest !== requestVersion) return;
    latestSensors = Array.isArray(sensors) ? sensors : [];
    renderSensors(latestSensors);
    setConnection(true);
    lastUpdated.textContent = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date());

    if (Date.now() - lastHistoryReload >= 60000) {
      const records = await fetchJson(`/api/history?${query}`);
      if (currentRequest !== requestVersion) return;
      historyRecords = Array.isArray(records) ? records : [];
      renderHistory();
      requestAnimationFrame(() => renderChart());
      lastHistoryReload = Date.now();
    }
  } catch (error) {
    if (currentRequest !== requestVersion) return;
    setConnection(false);
  }
}

async function loadSessionInfo() {
  try {
    const session = await fetchJson('/api/session');
    if (session && session.nama) {
      if (userBadge) userBadge.textContent = session.nama;
      if (userAvatar) userAvatar.textContent = session.nama.trim().charAt(0).toUpperCase() || 'A';
    }
  } catch (error) {
    // Redirect ditangani fetchJson
  }
}

groupButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeSelection = btn.dataset.kelompok;
    loadSelection(true);
  });
});

chartMetric.addEventListener('change', () => requestAnimationFrame(() => renderChart()));

previousPageButton.addEventListener('click', () => {
  if (historyPage > 0) {
    historyPage -= 1;
    renderHistory();
  }
});

nextPageButton.addEventListener('click', () => {
  if ((historyPage + 1) * pageSize < historyRecords.length) {
    historyPage += 1;
    renderHistory();
  }
});

window.addEventListener('resize', () => requestAnimationFrame(() => renderChart()));

if (typeof ResizeObserver !== 'undefined' && chartWrap) {
  const ro = new ResizeObserver(() => requestAnimationFrame(() => renderChart()));
  ro.observe(chartWrap);
}

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    const response = await fetch('/api/logout', { method: 'POST', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Sesi belum dapat diakhiri.');
    window.location.assign('/login');
  } catch (error) {
    dashboardError.textContent = error.message || 'Terjadi kesalahan saat keluar.';
    dashboardError.hidden = false;
    logoutButton.disabled = false;
  }
});

loadSessionInfo();
loadSelection();
window.setInterval(refreshLatest, 10000);