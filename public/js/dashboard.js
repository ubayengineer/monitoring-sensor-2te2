const KELOMPOK_LIST = [
  'Balikpapan Utara 1',
  'Balikpapan Utara 2',
  'Balikpapan Selatan',
  'Balikpapan Tengah',
  'Balikpapan Barat',
  'Balikpapan Kota 1',
  'Balikpapan Kota 2'
];

const metricRules = {
  suhu: { label: 'Suhu', unit: '°C', scale: 45, color: '#d2453d', lowSafe: 18, highSafe: 30, lowWarning: 16, highWarning: 35 },
  kelembapan: { label: 'Kelembapan', unit: '%', scale: 100, color: '#0b5c7a', safeMax: 85, warningMax: 95 },
  asap: { label: 'Asap', unit: 'raw', scale: 200, color: '#c27f0a', safeMax: 80, warningMax: 140 }
};

const statusInfo = {
  safe: { label: 'Aman', color: '#1f8a6b', priority: 0 },
  warning: { label: 'Waspada', color: '#c27f0a', priority: 1 },
  danger: { label: 'Bahaya', color: '#d2453d', priority: 2 },
  neutral: { label: 'Data tidak lengkap', color: '#7b8e99', priority: -1 }
};

const pageSize = 25;

const userBadge = document.getElementById('user-badge');
const ownerPanel = document.getElementById('owner-panel');
const addUserForm = document.getElementById('add-user-form');
const ownerFeedback = document.getElementById('owner-feedback');
const groupButtons = Array.from(document.querySelectorAll('#region-buttons .region-tab'));
const selectAllGroupsBtn = document.getElementById('select-all-groups');
const resetSingleGroupBtn = document.getElementById('reset-single-group');
const selectedRegionEl = document.getElementById('selected-region');
const ringSummaryGrid = document.getElementById('ring-summary-grid');
const sensorGrid = document.getElementById('sensor-grid');
const historyBody = document.getElementById('history-body');
const dashboardError = document.getElementById('dashboard-error');
const connectionDot = document.querySelector('.connection-dot');
const connectionLabel = document.getElementById('connection-label');
const lastUpdated = document.getElementById('last-updated');
const downloadLink = document.getElementById('download-link');
const chartCanvas = document.getElementById('history-chart');
const chartEmpty = document.getElementById('chart-empty');
const chartLegend = document.getElementById('chart-legend');
const chartMetric = document.getElementById('chart-metric');
const pageLabel = document.getElementById('page-label');
const previousPageButton = document.getElementById('previous-page');
const nextPageButton = document.getElementById('next-page');
const logoutButton = document.getElementById('logout-button');

let selectedGroups = [KELOMPOK_LIST[0]];
let latestSensors = [];
let historyRecords = [];
let historyPage = 0;
let requestVersion = 0;
let lastHistoryReload = 0;

function formatValue(value, digits = 1) {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('id-ID', { maximumFractionDigits: digits })
    : '—';
}

function formatDate(value) {
  if (!value) return 'Waktu tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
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
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') return 'neutral';
  const value = Number(rawValue);
  if (!Number.isFinite(value)) return 'neutral';

  if (metric === 'suhu') {
    const rule = metricRules.suhu;
    if (value >= rule.lowSafe && value <= rule.highSafe) return 'safe';
    if (value >= rule.lowWarning && value <= rule.highWarning) return 'warning';
    return 'danger';
  }

  const rule = metricRules[metric];
  if (value <= rule.safeMax) return 'safe';
  if (value <= rule.warningMax) return 'warning';
  return 'danger';
}

function getOverallStatus(sensor) {
  const metricStatuses = Object.keys(metricRules).map((metric) => classifyMetric(metric, sensor[metric]));
  if (metricStatuses.some((status) => status === 'neutral')) return 'neutral';
  return metricStatuses.reduce((worst, status) =>
    statusInfo[status].priority > statusInfo[worst].priority ? status : worst, 'safe');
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
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, (numeric / rule.scale) * 100));
}

function createGauge(metric, value) {
  const rule = metricRules[metric];
  const status = classifyMetric(metric, value);
  const percent = computePercent(metric, value);
  const gauge = makeElement('div', 'gauge');
  const ring = makeElement('div', 'gauge-ring');
  const inner = makeElement('div', 'gauge-inner');
  const shownValue = makeElement('span', 'gauge-value', `${Math.round(percent)}%`);
  const subRaw = makeElement('span', 'gauge-sub', `${formatValue(value, metric === 'suhu' ? 1 : 0)} ${rule.unit}`);
  const label = makeElement('span', 'gauge-label', rule.label);
  const statusLabel = makeElement('span', `gauge-status ${status}`, statusInfo[status].label);

  ring.style.setProperty('--progress', `${percent}%`);
  ring.style.setProperty('--gauge-color', statusInfo[status].color);
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', `${rule.label}: ${Math.round(percent)}% (${subRaw.textContent}), status ${statusInfo[status].label}`);

  inner.append(shownValue, subRaw);
  ring.appendChild(inner);
  gauge.append(ring, label, statusLabel);
  return gauge;
}

function renderRingSummary(sensors) {
  ringSummaryGrid.replaceChildren();

  ['suhu', 'kelembapan', 'asap'].forEach((metric) => {
    const rule = metricRules[metric];
    const validVals = sensors
      .map((item) => Number(item[metric]))
      .filter((num) => Number.isFinite(num));

    const avgRaw = validVals.length
      ? validVals.reduce((acc, cur) => acc + cur, 0) / validVals.length
      : null;

    const pct = avgRaw === null ? 0 : computePercent(metric, avgRaw);
    const status = avgRaw === null ? 'neutral' : classifyMetric(metric, avgRaw);

    const card = makeElement('article', 'ring-summary-card');
    const ring = makeElement('div', 'gauge-ring large');
    const inner = makeElement('div', 'gauge-inner large');
    const pctText = makeElement('span', 'gauge-value large', `${Math.round(pct)}%`);
    const rawText = makeElement('span', 'gauge-sub', avgRaw === null ? '—' : `${formatValue(avgRaw, 1)} ${rule.unit}`);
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
    sensorGrid.appendChild(makeElement(
      'div',
      'empty-state',
      `Belum ada data untuk ${selectedGroups.join(', ')}.`
    ));
    return;
  }

  sensors.forEach((sensor) => {
    const card = makeElement('article', 'sensor-card');
    const header = makeElement('div', 'sensor-card-header');
    const details = makeElement('div');
    const name = makeElement('div', 'sensor-id', `${sensor.wilayah} · ${sensor.sensor_id || 'Sensor'}`);
    const date = makeElement('div', 'sensor-time', `Terakhir dibaca ${formatDate(sensor.waktu)}`);
    const status = getOverallStatus(sensor);
    const gauges = makeElement('div', 'gauge-grid');

    details.append(name, date);
    header.append(details, createStatusPill(status));
    ['suhu', 'kelembapan', 'asap'].forEach((metric) => gauges.appendChild(createGauge(metric, sensor[metric])));
    card.append(header, gauges);
    sensorGrid.appendChild(card);
  });
}

function buildTrendSeries(records, mode) {
  const metricsToPlot = mode === 'all' ? ['suhu', 'kelembapan', 'asap'] : [mode];

  return metricsToPlot.map((metric) => {
    const rule = metricRules[metric];
    const points = records
      .map((record) => ({
        date: new Date(record.waktu),
        value: Number(record[metric])
      }))
      .filter((pt) => Number.isFinite(pt.value) && !Number.isNaN(pt.date.getTime()))
      .sort((a, b) => a.date - b.date);

    return {
      key: metric,
      label: `${rule.label} (${rule.unit})`,
      color: rule.color,
      points
    };
  });
}

function renderChart() {
  const mode = chartMetric.value;
  const seriesList = buildTrendSeries(historyRecords, mode).filter((item) => item.points.length > 0);
  const context = chartCanvas.getContext('2d');
  const bounds = chartCanvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(bounds.width, 300);
  const height = Math.max(bounds.height, 220);

  chartCanvas.width = Math.round(width * ratio);
  chartCanvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  chartLegend.replaceChildren();

  const hasData = seriesList.length > 0;
  chartEmpty.hidden = hasData;
  chartCanvas.style.display = hasData ? 'block' : 'none';
  if (!hasData) return;

  let minVal = Infinity;
  let maxVal = -Infinity;
  seriesList.forEach((s) => s.points.forEach((pt) => {
    minVal = Math.min(minVal, pt.value);
    maxVal = Math.max(maxVal, pt.value);
  }));
  if (minVal === maxVal) {
    minVal -= 1;
    maxVal += 1;
  }
  const padVal = (maxVal - minVal) * 0.12;
  minVal -= padVal;
  maxVal += padVal;

  const allTimes = seriesList.flatMap((s) => s.points.map((pt) => pt.date.getTime()));
  let firstTime = Math.min(...allTimes);
  let lastTime = Math.max(...allTimes);
  if (firstTime === lastTime) {
    firstTime -= 30000;
    lastTime += 30000;
  }

  const margin = { top: 14, right: 16, bottom: 38, left: 48 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;

  const xPos = (date) => margin.left + ((date.getTime() - firstTime) / (lastTime - firstTime)) * plotWidth;
  const yPos = (val) => margin.top + ((maxVal - val) / (maxVal - minVal)) * plotHeight;

  context.font = '11px system-ui, sans-serif';
  context.textBaseline = 'middle';
  for (let i = 0; i <= 4; i += 1) {
    const val = minVal + ((maxVal - minVal) * i) / 4;
    const y = margin.top + (plotHeight * i) / 4;
    context.strokeStyle = '#e4ecf0';
    context.beginPath();
    context.moveTo(margin.left, y);
    context.lineTo(width - margin.right, y);
    context.stroke();

    context.fillStyle = '#5d7280';
    context.textAlign = 'right';
    context.fillText(formatValue(val, 0), margin.left - 8, y);
  }

  seriesList.forEach((series) => {
    context.strokeStyle = series.color;
    context.lineWidth = 2.2;
    context.lineJoin = 'round';
    context.beginPath();
    series.points.forEach((pt, idx) => {
      const x = xPos(pt.date);
      const y = yPos(pt.value);
      if (idx === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();

    const legend = makeElement('span', 'legend-item');
    const swatch = makeElement('span', 'legend-swatch');
    swatch.style.backgroundColor = series.color;
    legend.append(swatch, document.createTextNode(series.label));
    chartLegend.appendChild(legend);
  });

  context.fillStyle = '#5d7280';
  context.textAlign = 'center';
  context.textBaseline = 'top';
  const ticks = 5;
  for (let t = 0; t < ticks; t += 1) {
    const time = firstTime + ((lastTime - firstTime) * t) / (ticks - 1);
    const d = new Date(time);
    context.fillText(
      new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(d),
      xPos(d),
      height - margin.bottom + 12
    );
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
    const row = makeElement('tr');
    const cell = makeElement('td', 'table-empty', `Belum ada riwayat untuk ${selectedGroups.join(', ')}.`);
    cell.colSpan = 7;
    row.appendChild(cell);
    historyBody.appendChild(row);
    return;
  }

  pageRecords.forEach((record) => {
    const row = makeElement('tr');
    appendCell(row, formatDate(record.waktu));
    appendCell(row, record.wilayah || '—');
    appendCell(row, record.sensor_id || '—');
    appendCell(row, `${formatValue(record.suhu, 1)} °C`);
    appendCell(row, `${formatValue(record.kelembapan, 1)} %`);
    appendCell(row, `${formatValue(record.asap, 1)} raw`);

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

function syncGroupButtons() {
  groupButtons.forEach((btn) => {
    const active = selectedGroups.includes(btn.dataset.kelompok);
    btn.classList.toggle('is-selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  selectedRegionEl.textContent = selectedGroups.length === KELOMPOK_LIST.length
    ? 'Semua Kelompok Wilayah'
    : selectedGroups.join(', ');
  downloadLink.href = `/api/download?kelompok=${encodeURIComponent(selectedGroups.join(','))}`;
}

async function loadSelectedGroups() {
  syncGroupButtons();
  historyPage = 0;
  requestVersion += 1;
  const currentRequest = requestVersion;

  dashboardError.hidden = true;
  sensorGrid.setAttribute('aria-busy', 'true');
  sensorGrid.replaceChildren(makeElement('div', 'empty-state', 'Memuat pembacaan sensor...'));
  historyBody.replaceChildren();

  try {
    const encoded = encodeURIComponent(selectedGroups.join(','));
    const [sensors, records] = await Promise.all([
      fetchJson(`/api/sensor?kelompok=${encoded}`),
      fetchJson(`/api/history?kelompok=${encoded}`)
    ]);
    if (currentRequest !== requestVersion) return;

    latestSensors = sensors;
    historyRecords = records;
    renderSensors(latestSensors);
    renderHistory();
    renderChart();
    lastHistoryReload = Date.now();
    setConnection(true);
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
    dashboardError.textContent = error.message || 'Terjadi kesalahan saat memuat dashboard.';
    dashboardError.hidden = false;
    setConnection(false);
  }
}

async function refreshLatest() {
  if (document.hidden) return;
  const currentRequest = requestVersion;
  try {
    const encoded = encodeURIComponent(selectedGroups.join(','));
    const sensors = await fetchJson(`/api/sensor?kelompok=${encoded}`);
    if (currentRequest !== requestVersion) return;
    latestSensors = sensors;
    renderSensors(latestSensors);
    setConnection(true);
    lastUpdated.textContent = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date());

    if (Date.now() - lastHistoryReload >= 60000) {
      historyRecords = await fetchJson(`/api/history?kelompok=${encoded}`);
      if (currentRequest !== requestVersion) return;
      renderHistory();
      renderChart();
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
    userBadge.textContent = `${session.nama} (${session.role})`;
    if (session.role === 'owner' && ownerPanel) {
      ownerPanel.hidden = false;
    }
  } catch (error) {
    // Redirect ditangani fetchJson
  }
}

if (addUserForm) {
  addUserForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    ownerFeedback.hidden = true;

    const nama = document.getElementById('new-user-name').value.trim();
    const password = document.getElementById('new-user-password').value;
    const role = document.getElementById('new-user-role').value;

    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ nama, password, role })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Gagal menambahkan akun.');

      ownerFeedback.textContent = `Akun "${result.nama}" (${result.role}) berhasil ditambahkan.`;
      ownerFeedback.className = 'owner-feedback success';
      ownerFeedback.hidden = false;
      addUserForm.reset();
    } catch (error) {
      ownerFeedback.textContent = error.message || 'Terjadi kesalahan saat membuat akun.';
      ownerFeedback.className = 'owner-feedback error';
      ownerFeedback.hidden = false;
    }
  });
}

groupButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.kelompok;
    if (selectedGroups.includes(target)) {
      if (selectedGroups.length > 1) {
        selectedGroups = selectedGroups.filter((g) => g !== target);
      }
    } else {
      selectedGroups = [...selectedGroups, target];
    }
    loadSelectedGroups();
  });
});

selectAllGroupsBtn.addEventListener('click', () => {
  selectedGroups = [...KELOMPOK_LIST];
  loadSelectedGroups();
});

resetSingleGroupBtn.addEventListener('click', () => {
  selectedGroups = [selectedGroups[0] || KELOMPOK_LIST[0]];
  loadSelectedGroups();
});

chartMetric.addEventListener('change', renderChart);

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

window.addEventListener('resize', renderChart);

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
loadSelectedGroups();
window.setInterval(refreshLatest, 10000);