const regions = [
  'Balikpapan Utara',
  'Balikpapan Selatan',
  'Balikpapan Timur',
  'Balikpapan Barat',
  'Balikpapan Tengah',
  'Balikpapan Kota'
];

const metricRules = {
  suhu: { label: 'Suhu', unit: '°C', scale: 45, lowSafe: 18, highSafe: 30, lowWarning: 16, highWarning: 35 },
  asap: { label: 'Asap', unit: 'raw', scale: 500, safeMax: 100, warningMax: 300 },
  udara: { label: 'Udara', unit: 'raw', scale: 500, safeMax: 100, warningMax: 300 }
};

const statusInfo = {
  safe: { label: 'Aman', color: '#32875a', priority: 0 },
  warning: { label: 'Waspada', color: '#bc8129', priority: 1 },
  danger: { label: 'Bahaya', color: '#c64f47', priority: 2 },
  neutral: { label: 'Data tidak lengkap', color: '#89958d', priority: -1 }
};

const chartColors = ['#237b54', '#547db5', '#c1842b', '#a25b9a', '#3195a0', '#ce6455'];
const pageSize = 25;
const isAdminDashboard = document.body.dataset.dashboardRole === 'admin';

const regionTabs = Array.from(document.querySelectorAll('.region-tab'));
const selectedRegion = document.getElementById('selected-region');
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
const overviewGrid = document.getElementById('region-overview-grid');

const initialWilayah = new URLSearchParams(window.location.search).get('wilayah');
let activeRegion = regions.includes(initialWilayah) ? initialWilayah : regions[0];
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

function createStatusPill(status, extraClass = '') {
  return makeElement('span', `status-pill ${status} ${extraClass}`.trim(), statusInfo[status].label);
}

function createGauge(metric, value) {
  const rule = metricRules[metric];
  const status = classifyMetric(metric, value);
  const numericValue = Number(value);
  const progress = Number.isFinite(numericValue)
    ? Math.max(0, Math.min(100, (numericValue / rule.scale) * 100))
    : 0;
  const gauge = makeElement('div', 'gauge');
  const ring = makeElement('div', 'gauge-ring');
  const inner = makeElement('div', 'gauge-inner');
  const shownValue = makeElement('span', 'gauge-value', formatValue(value, metric === 'suhu' ? 1 : 0));
  const label = makeElement('span', 'gauge-label', `${rule.label} · ${rule.unit}`);
  const statusLabel = makeElement('span', `gauge-status ${status}`, statusInfo[status].label);

  ring.style.setProperty('--progress', `${progress}%`);
  ring.style.setProperty('--gauge-color', statusInfo[status].color);
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', `${rule.label}: ${shownValue.textContent} ${rule.unit}, status ${statusInfo[status].label}`);
  inner.appendChild(shownValue);
  ring.appendChild(inner);
  gauge.append(ring, label, statusLabel);
  return gauge;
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

  if (!sensors.length) {
    sensorGrid.appendChild(makeElement(
      'div',
      'empty-state',
      `Belum ada data untuk ${activeRegion}. Data sensor perlu menyertakan wilayah dan sensor_id.`
    ));
    renderCounts([]);
    return;
  }

  sensors.forEach((sensor) => {
    const card = makeElement('article', 'sensor-card');
    const header = makeElement('div', 'sensor-card-header');
    const details = makeElement('div');
    const name = makeElement('div', 'sensor-id', `Sensor ${sensor.sensor_id || 'tanpa ID'}`);
    const date = makeElement('div', 'sensor-time', `Terakhir dibaca ${formatDate(sensor.waktu)}`);
    const status = getOverallStatus(sensor);
    const gauges = makeElement('div', 'gauge-grid');

    details.append(name, date);
    header.append(details, createStatusPill(status));
    Object.keys(metricRules).forEach((metric) => gauges.appendChild(createGauge(metric, sensor[metric])));
    card.append(header, gauges);
    sensorGrid.appendChild(card);
  });

  renderCounts(sensors);
}

function getChartSeries(records, metric) {
  const grouped = new Map();
  records.forEach((record) => {
    const value = Number(record[metric]);
    const date = new Date(record.waktu);
    if (!Number.isFinite(value) || Number.isNaN(date.getTime())) return;
    const sensorId = String(record.sensor_id || 'Sensor');
    if (!grouped.has(sensorId)) grouped.set(sensorId, []);
    grouped.get(sensorId).push({ date, value });
  });

  return Array.from(grouped.entries()).map(([sensorId, points]) => ({
    sensorId,
    points: points.sort((a, b) => a.date - b.date)
  }));
}

function downsample(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const sampled = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let index = 0; index < maxPoints; index += 1) {
    sampled.push(points[Math.round(index * step)]);
  }
  return sampled;
}

function renderChart() {
  const metric = chartMetric.value;
  const series = getChartSeries(historyRecords, metric);
  const context = chartCanvas.getContext('2d');
  const bounds = chartCanvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(bounds.width, 300);
  const height = Math.max(bounds.height, 200);

  chartCanvas.width = Math.round(width * ratio);
  chartCanvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  chartLegend.replaceChildren();
  chartEmpty.hidden = series.length > 0;
  chartCanvas.style.display = series.length ? 'block' : 'none';

  if (!series.length) return;

  const sampledSeries = series.map((item) => ({
    sensorId: item.sensorId,
    points: downsample(item.points, 240)
  }));
  let minimum = Infinity;
  let maximum = -Infinity;
  sampledSeries.forEach((item) => item.points.forEach((point) => {
    minimum = Math.min(minimum, point.value);
    maximum = Math.max(maximum, point.value);
  }));
  if (minimum === maximum) {
    minimum -= 1;
    maximum += 1;
  }
  const padding = (maximum - minimum) * 0.12;
  minimum -= padding;
  maximum += padding;

  const margin = { top: 12, right: 15, bottom: 40, left: 48 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const allDates = sampledSeries.flatMap((item) => item.points.map((point) => point.date.getTime()));
  let firstTime = Math.min(...allDates);
  let lastTime = Math.max(...allDates);
  if (firstTime === lastTime) {
    firstTime -= 30000;
    lastTime += 30000;
  }
  const x = (date) => margin.left + ((date.getTime() - firstTime) / (lastTime - firstTime)) * plotWidth;
  const y = (value) => margin.top + ((maximum - value) / (maximum - minimum)) * plotHeight;

  context.font = '10px system-ui, sans-serif';
  context.textBaseline = 'middle';
  for (let line = 0; line <= 4; line += 1) {
    const value = minimum + ((maximum - minimum) * line) / 4;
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

  sampledSeries.forEach((item, seriesIndex) => {
    const color = chartColors[seriesIndex % chartColors.length];
    const points = item.points;
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.beginPath();
    points.forEach((point, index) => {
      const pointX = x(point.date);
      const pointY = y(point.value);
      if (index === 0) context.moveTo(pointX, pointY);
      else context.lineTo(pointX, pointY);
    });
    context.stroke();

    if (points.length === 1) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(x(points[0].date), y(points[0].value), 3, 0, Math.PI * 2);
      context.fill();
    }

    const legend = makeElement('span', 'legend-item');
    const swatch = makeElement('span', 'legend-swatch');
    swatch.style.backgroundColor = color;
    legend.append(swatch, document.createTextNode(item.sensorId));
    chartLegend.appendChild(legend);
  });

  const tickCount = 5;
  context.fillStyle = '#8c978f';
  context.textAlign = 'center';
  context.textBaseline = 'top';
  for (let tick = 0; tick < tickCount; tick += 1) {
    const time = firstTime + ((lastTime - firstTime) * tick) / (tickCount - 1);
    const date = new Date(time);
    const dateRange = lastTime - firstTime;
    const labelOptions = dateRange > 24 * 60 * 60 * 1000
      ? { day: '2-digit', month: 'short' }
      : { hour: '2-digit', minute: '2-digit' };
    context.fillText(
      new Intl.DateTimeFormat('id-ID', labelOptions).format(date),
      x(date),
      height - margin.bottom + 12
    );
  }
}

function appendCell(row, value) {
  row.appendChild(makeElement('td', '', value));
}

async function deleteSensorRecord(recordId, button) {
  button.disabled = true;
  try {
    const response = await fetch(`/api/admin/sensor/${encodeURIComponent(recordId)}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json' }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Gagal menghapus rekaman.');
    await loadRegion(activeRegion);
    await loadOverviewSummaries();
  } catch (error) {
    dashboardError.textContent = error.message;
    dashboardError.hidden = false;
    button.disabled = false;
  }
}

function renderHistory() {
  const colSpan = isAdminDashboard ? 7 : 6;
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
    const cell = makeElement('td', 'table-empty', `Belum ada riwayat untuk ${activeRegion}.`);
    cell.colSpan = colSpan;
    row.appendChild(cell);
    historyBody.appendChild(row);
    return;
  }

  pageRecords.forEach((record) => {
    const row = makeElement('tr');
    appendCell(row, formatDate(record.waktu));
    appendCell(row, record.sensor_id || '—');
    appendCell(row, formatValue(record.suhu, 1));
    appendCell(row, formatValue(record.asap, 0));
    appendCell(row, formatValue(record.udara, 0));

    const statusCell = makeElement('td');
    const overallStatus = getOverallStatus(record);
    statusCell.appendChild(makeElement('span', `table-status ${overallStatus}`, statusInfo[overallStatus].label));
    row.appendChild(statusCell);

    if (isAdminDashboard) {
      const actionCell = makeElement('td');
      const deleteBtn = makeElement('button', 'btn-sm danger', 'Hapus');
      deleteBtn.type = 'button';
      deleteBtn.addEventListener('click', () => deleteSensorRecord(record.id, deleteBtn));
      actionCell.appendChild(deleteBtn);
      row.appendChild(actionCell);
    }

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

function syncActiveTabs(region) {
  regionTabs.forEach((tab) => {
    const selected = tab.dataset.region === region;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  if (overviewGrid) {
    overviewGrid.querySelectorAll('.overview-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.region === region);
    });
  }
}

async function loadOverviewSummaries() {
  if (!overviewGrid) return;
  try {
    const data = await fetchJson('/api/summary');
    overviewGrid.replaceChildren();
    (data.regions || []).forEach((item) => {
      const card = makeElement('button', 'overview-card');
      card.type = 'button';
      card.dataset.region = item.wilayah;
      card.classList.toggle('active', item.wilayah === activeRegion);

      let worst = item.sensors && item.sensors.length ? 'safe' : 'neutral';
      (item.sensors || []).forEach((sensor) => {
        const st = getOverallStatus(sensor);
        if (statusInfo[st].priority > statusInfo[worst].priority) worst = st;
      });

      const title = makeElement('div', 'overview-card-title', item.wilayah);
      const meta = makeElement('div', 'overview-card-meta', `${item.sensorCount} sensor aktif · ${item.totalRecords} rekaman`);
      const badgeText = item.sensors && item.sensors.length ? statusInfo[worst].label : 'Belum ada data';
      const statusBadge = makeElement('span', `overview-card-status ${worst}`, badgeText);

      card.append(title, meta, statusBadge);
      card.addEventListener('click', () => {
        syncActiveTabs(item.wilayah);
        loadRegion(item.wilayah);
      });
      overviewGrid.appendChild(card);
    });
  } catch (error) {
    // Non-blocking overview summary
  }
}

async function loadCurrentUser() {
  try {
    const me = await fetchJson('/api/me');
    const nameEl = document.getElementById('auth-username');
    const switchAdminLink = document.getElementById('switch-admin-link');
    if (nameEl && me.nama) nameEl.textContent = me.nama;
    if (switchAdminLink && me.role === 'admin') {
      switchAdminLink.hidden = false;
    }
  } catch (error) {
    // Redirect handled by fetchJson on 401
  }
}

async function loadRegion(region) {
  activeRegion = region;
  historyPage = 0;
  requestVersion += 1;
  const currentRequest = requestVersion;

  syncActiveTabs(region);
  selectedRegion.textContent = region;
  const matchedTab = regionTabs.find((tab) => tab.dataset.region === region);
  if (matchedTab) {
    document.getElementById('region-panel').setAttribute('aria-labelledby', matchedTab.id);
  }
  if (downloadLink) {
    downloadLink.href = `/api/download?wilayah=${encodeURIComponent(region)}`;
  }

  dashboardError.hidden = true;
  sensorGrid.setAttribute('aria-busy', 'true');
  sensorGrid.replaceChildren(makeElement('div', 'empty-state', 'Memuat pembacaan sensor...'));
  historyBody.replaceChildren();

  try {
    const encodedRegion = encodeURIComponent(region);
    const [sensors, records] = await Promise.all([
      fetchJson(`/api/sensor?wilayah=${encodedRegion}`),
      fetchJson(`/api/history?wilayah=${encodedRegion}`)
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
    sensorGrid.replaceChildren(makeElement('div', 'empty-state', 'Data belum dapat dimuat. Periksa koneksi dan konfigurasi database.'));
    historyBody.replaceChildren();
    dashboardError.textContent = error.message || 'Terjadi kesalahan saat memuat dashboard.';
    dashboardError.hidden = false;
    setConnection(false);
    console.error('Gagal memuat dashboard:', error);
  }
}

async function refreshLatest() {
  if (document.hidden) return;
  const region = activeRegion;
  const currentRequest = requestVersion;
  try {
    const sensors = await fetchJson(`/api/sensor?wilayah=${encodeURIComponent(region)}`);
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
      try {
        historyRecords = await fetchJson(`/api/history?wilayah=${encodeURIComponent(region)}`);
        if (currentRequest !== requestVersion) return;
        renderHistory();
        renderChart();
        lastHistoryReload = Date.now();
      } catch (historyError) {
        console.error('Gagal memperbarui riwayat sensor:', historyError);
      }
    }
  } catch (error) {
    if (currentRequest !== requestVersion) return;
    setConnection(false);
    console.error('Gagal memperbarui pembacaan sensor:', error);
  }
}

regionTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => {
    loadRegion(tab.dataset.region);
  });

  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === 'ArrowLeft') nextIndex = (index + regionTabs.length - 1) % regionTabs.length;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % regionTabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = regionTabs.length - 1;
    regionTabs[nextIndex].focus();
    regionTabs[nextIndex].click();
  });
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
    if (!response.ok) throw new Error('Sesi belum dapat diakhiri. Silakan coba kembali.');
    window.location.assign('/login');
  } catch (error) {
    dashboardError.textContent = error.message || 'Terjadi kesalahan saat keluar.';
    dashboardError.hidden = false;
    logoutButton.disabled = false;
  }
});

window.sensorlyDashboard = {
  renderChart
};

loadCurrentUser();
loadOverviewSummaries();
loadRegion(activeRegion);
window.setInterval(refreshLatest, 10000);
