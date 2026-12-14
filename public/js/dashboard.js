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
const metricShort = { suhu: 'Suhu', kelembapan: 'Lembap', asap: 'Asap', udara: 'Udara' };

const metricRules = {
  suhu: {
    label: 'Suhu',
    unit: '°C',
    scale: 45,
    color: '#d2453d',
    // Sama dengan alat: Aman <= 32, Waspada > 32, Bahaya > 35 (°C)
    safeMax: 32,
    warningMax: 35
  },
  kelembapan: {
    label: 'Kelembapan',
    unit: '%',
    scale: 100,
    color: '#0b5c7a',
    // Alat tidak memakai kelembapan untuk alarm, jadi hanya ditampilkan (selalu Aman bila ada nilainya)
    informational: true
  },
  asap: {
    label: 'Asap',
    unit: 'raw',
    scale: 500,
    color: '#c27f0a',
    // Nilai asap dikirim alat dalam skala 0-500: 1200 ADC = 100 (batas Aman), 2000 ADC = 300 (batas Waspada)
    safeMax: 100,
    warningMax: 300
  },
  udara: {
    label: 'Kualitas Udara',
    unit: 'µg/m³',
    scale: 300,
    color: '#1f8a6b',
    // Sama dengan alat (PM2.5): Aman <= 55, Waspada > 55, Bahaya > 150 µg/m³
    safeMax: 55,
    warningMax: 150
  }
};

const statusInfo = {
  safe: { label: 'Aman', color: '#1f8a6b', priority: 0 },
  warning: { label: 'Waspada', color: '#c27f0a', priority: 1 },
  danger: { label: 'Bahaya', color: '#d2453d', priority: 2 },
  neutral: { label: 'Data tidak lengkap', color: '#7b8e99', priority: -1 }
};

const pageSize = 25;

// ===== Pengaturan realtime =====
const ACTIVE_TIMEOUT_MS = 60 * 1000;   // sensor dianggap aktif bila data terakhir <= 60 detik
const POLL_MS = 5000;                  // ambil data terbaru tiap 5 detik
const HISTORY_RELOAD_MS = 30000;       // muat ulang riwayat/grafik tiap 30 detik
const TIME_OFFSET_MS = 0;              // koreksi selisih jam server/database (ms), mis. 8 * 3600 * 1000

const menuOpenButton = document.getElementById('menu-open');
const menuCloseButton = document.getElementById('menu-close');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');

const userBadge = document.getElementById('user-badge');
const userAvatar = document.getElementById('user-avatar');
const groupGrid = document.getElementById('group-grid');
const allButton = document.querySelector('.all-tab');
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
const refreshHistoryButton = document.getElementById('refresh-history');
const historyUpdated = document.getElementById('history-updated');
const deleteSelectedButton = document.getElementById('delete-selected');
const deleteSelectedLabel = document.getElementById('delete-selected-label');
const selectAllBox = document.getElementById('select-all');
const selectColHead = document.getElementById('select-col-head');
const heroRing = document.getElementById('hero-ring');
const statGroupsActive = document.getElementById('stat-groups-active');
const statGroupsTotal = document.getElementById('stat-groups-total');
const statSensors = document.getElementById('stat-sensors');
const statOffline = document.getElementById('stat-offline');
const statWarning = document.getElementById('stat-warning');
const statDanger = document.getElementById('stat-danger');
const activityList = document.getElementById('activity-list');

let activeSelection = 'ALL'; // 'ALL' atau salah satu nama kelompok di KELOMPOK_LIST
let allSensors = [];         // pembacaan terbaru tiap sensor, semua kelompok
let historyRecords = [];
let historyPage = 0;
let isOwner = false;         // hanya owner yang boleh memilih & menghapus riwayat
const selectedIds = new Set(); // id rekaman yang dicentang (bertahan antar halaman)
let deletingHistory = false;
let requestVersion = 0;
let lastHistoryReload = 0;
let dataLoaded = false;
let previousGroups = null;
const activityLog = [];
const groupRefs = {};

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

  const rule = metricRules[metric];
  if (rule.informational) return 'safe';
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

// ===== Waktu & status keaktifan =====
function sensorTime(record) {
  const date = parseSqlDate(record && record.waktu);
  return date ? date.getTime() + TIME_OFFSET_MS : null;
}

function ageMs(time) {
  return time === null || time === undefined ? Infinity : Math.max(0, Date.now() - time);
}

function isLive(time) {
  return ageMs(time) <= ACTIVE_TIMEOUT_MS;
}

function formatAge(time) {
  if (time === null || time === undefined) return 'belum ada data';
  const seconds = Math.floor(ageMs(time) / 1000);
  if (seconds < 5) return 'baru saja';
  if (seconds < 60) return `${seconds} detik lalu`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

function shortName(name) {
  return name.replace(/^Balikpapan\s+/, '');
}

function worstStatus(statuses) {
  const known = statuses.filter((s) => s !== 'neutral');
  if (!known.length) return 'neutral';
  return known.reduce((worst, st) => (statusInfo[st].priority > statusInfo[worst].priority ? st : worst), 'safe');
}

function computeGroup(name) {
  const sensors = allSensors.filter((s) => s.wilayah === name);
  const times = sensors.map(sensorTime).filter((t) => t !== null);
  const lastTime = times.length ? Math.max(...times) : null;
  const liveSensors = sensors.filter((s) => isLive(sensorTime(s)));
  const basis = liveSensors.length ? liveSensors : sensors;

  const avg = {};
  metricOrder.forEach((metric) => {
    const values = basis.map((s) => toFiniteNumber(s[metric])).filter((n) => n !== null);
    avg[metric] = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  });

  return {
    name,
    sensors,
    total: sensors.length,
    liveCount: liveSensors.length,
    active: liveSensors.length > 0,
    lastTime,
    avg,
    status: worstStatus(basis.map(getOverallStatus))
  };
}

// ===== Kartu kelompok =====
function buildGroupCards() {
  groupGrid.replaceChildren();

  KELOMPOK_LIST.forEach((name) => {
    const card = makeElement('button', 'group-card');
    card.type = 'button';
    card.dataset.kelompok = name;
    card.dataset.state = 'loading';
    card.dataset.status = 'neutral';
    card.setAttribute('aria-pressed', 'false');

    const head = makeElement('div', 'group-head');
    const titles = makeElement('div', 'group-titles');
    titles.append(makeElement('span', 'group-region', 'Balikpapan'), makeElement('h3', 'group-name', shortName(name)));
    const badge = makeElement('span', 'live-badge wait');
    const badgeText = makeElement('span', '', 'Memuat');
    badge.appendChild(badgeText);
    head.append(titles, badge);

    const age = makeElement('p', 'group-age', 'Memuat data...');

    const tiles = makeElement('div', 'metric-tiles');
    const tileRefs = {};
    metricOrder.forEach((metric) => {
      const tile = makeElement('div', 'metric-tile');
      tile.dataset.status = 'neutral';
      const label = makeElement('span', 'metric-label', metricShort[metric]);
      const valueRow = makeElement('div', 'metric-value-row');
      const value = makeElement('strong', 'metric-value', '—');
      const unit = makeElement('small', 'metric-unit', metricRules[metric].unit);
      valueRow.append(value, unit);
      const track = makeElement('div', 'metric-track');
      const bar = makeElement('div', 'metric-bar');
      track.appendChild(bar);
      tile.append(label, valueRow, track);
      tiles.appendChild(tile);
      tileRefs[metric] = { tile, value, bar };
    });

    const foot = makeElement('div', 'group-foot');
    const pill = makeElement('span', 'status-pill neutral', 'Memuat');
    const sensors = makeElement('span', 'group-sensors', '—');
    foot.append(pill, sensors);

    card.append(head, age, tiles, foot);
    card.addEventListener('click', () => selectGroup(name, true));
    groupGrid.appendChild(card);

    groupRefs[name] = { card, badge, badgeText, age, tiles: tileRefs, pill, sensors };
  });
}

function setTextWithFlash(element, text) {
  if (element.textContent === text) return;
  element.textContent = text;
  element.classList.remove('tick');
  void element.offsetWidth; // mulai ulang animasi
  element.classList.add('tick');
}

function updateGroupCard(group) {
  const ref = groupRefs[group.name];
  if (!ref) return;

  const state = !dataLoaded ? 'loading' : group.total === 0 ? 'empty' : group.active ? 'active' : 'offline';
  const status = state === 'active' ? group.status : 'neutral';

  ref.card.dataset.state = state;
  ref.card.dataset.status = status;
  ref.badge.className = `live-badge ${state === 'active' ? 'on' : state === 'offline' ? 'off' : 'wait'}`;
  ref.badgeText.textContent = { loading: 'Memuat', empty: 'Belum ada data', active: 'Aktif', offline: 'Tidak aktif' }[state];

  ref.age.textContent = state === 'loading'
    ? 'Memuat data...'
    : state === 'empty'
      ? 'Belum pernah mengirim data'
      : `Data terakhir ${formatAge(group.lastTime)}`;

  metricOrder.forEach((metric) => {
    const tileRef = ref.tiles[metric];
    const value = group.avg[metric];
    const digits = metric === 'suhu' || metric === 'kelembapan' ? 1 : 0;
    setTextWithFlash(tileRef.value, value === null ? '—' : formatValue(value, digits));
    tileRef.tile.dataset.status = value === null ? 'neutral' : classifyMetric(metric, value);
    tileRef.bar.style.width = `${value === null ? 0 : computePercent(metric, value)}%`;
  });

  ref.pill.className = `status-pill ${status}`;
  ref.pill.textContent = state === 'active'
    ? statusInfo[group.status].label
    : state === 'offline'
      ? 'Terputus'
      : state === 'empty'
        ? 'Menunggu data'
        : 'Memuat';
  ref.sensors.textContent = group.total ? `${group.liveCount}/${group.total} sensor aktif` : '—';
}

function updateHero(groups) {
  const activeGroups = groups.filter((g) => g.active);
  const totalSensors = groups.reduce((sum, g) => sum + g.total, 0);
  const liveSensors = groups.reduce((sum, g) => sum + g.liveCount, 0);

  statGroupsActive.textContent = String(activeGroups.length);
  statGroupsTotal.textContent = `/ ${groups.length}`;
  heroRing.style.setProperty('--progress', `${(activeGroups.length / groups.length) * 100}%`);
  heroRing.setAttribute('aria-label', `${activeGroups.length} dari ${groups.length} kelompok aktif`);
  statSensors.textContent = `${liveSensors}/${totalSensors}`;
  statOffline.textContent = String(groups.length - activeGroups.length);
  statWarning.textContent = String(activeGroups.filter((g) => g.status === 'warning').length);
  statDanger.textContent = String(activeGroups.filter((g) => g.status === 'danger').length);
}

// ===== Aktivitas realtime =====
function addActivity(kind, text) {
  activityLog.unshift({ kind, text, time: new Date() });
  if (activityLog.length > 8) activityLog.pop();
  renderActivity();
}

function renderActivity() {
  activityList.replaceChildren();
  if (!activityLog.length) {
    activityList.appendChild(makeElement('li', 'activity-empty', 'Belum ada perubahan status.'));
    return;
  }
  const fmt = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  activityLog.forEach((item) => {
    const li = makeElement('li', `activity-item ${item.kind}`);
    li.append(makeElement('span', 'activity-dot'), makeElement('span', 'activity-text', item.text), makeElement('time', '', fmt.format(item.time)));
    activityList.appendChild(li);
  });
}

function detectTransitions(groups) {
  if (previousGroups) {
    groups.forEach((group) => {
      const before = previousGroups[group.name];
      if (!before) return;
      const label = shortName(group.name);
      if (before.active && !group.active) {
        addActivity('offline', `${label} tidak aktif — tidak ada data baru`);
      } else if (!before.active && group.active) {
        addActivity('online', `${label} kembali aktif`);
      } else if (group.active && before.status !== group.status && group.status !== 'neutral') {
        const kind = group.status === 'safe' ? 'online' : group.status;
        addActivity(kind, `${label} berubah menjadi ${statusInfo[group.status].label.toLowerCase()}`);
      }
    });
  }
  previousGroups = {};
  groups.forEach((g) => { previousGroups[g.name] = { active: g.active, status: g.status }; });
}

function evaluateGroups() {
  const groups = KELOMPOK_LIST.map(computeGroup);
  groups.forEach(updateGroupCard);
  updateHero(groups);
  if (dataLoaded) detectTransitions(groups);
}

// Perbarui teks "x detik lalu" dan lencana aktif pada kartu sensor tiap detik
function refreshLiveLabels() {
  document.querySelectorAll('[data-live-time]').forEach((badge) => {
    const raw = badge.dataset.liveTime;
    const time = raw === '' ? null : Number(raw);
    const live = isLive(time);
    badge.className = `live-badge ${live ? 'on' : 'off'}`;
    const text = badge.querySelector('span');
    if (text) text.textContent = live ? 'Aktif' : 'Tidak aktif';
    const card = badge.closest('.sensor-card');
    if (card) card.classList.toggle('is-offline', !live);
  });

  document.querySelectorAll('[data-age-time]').forEach((el) => {
    const raw = el.dataset.ageTime;
    const time = raw === '' ? null : Number(raw);
    el.textContent = `${formatAge(time)} · ${formatDate(el.dataset.ageRaw)}`;
  });
}

// ===== Detail kelompok terpilih =====
function getSelectedSensors() {
  return activeSelection === 'ALL' ? allSensors : allSensors.filter((s) => s.wilayah === activeSelection);
}

function renderCounts(sensors) {
  const counts = { safe: 0, warning: 0, danger: 0, neutral: 0, offline: 0 };
  sensors.forEach((sensor) => {
    if (!isLive(sensorTime(sensor))) counts.offline += 1;
    else counts[getOverallStatus(sensor)] += 1;
  });

  const container = document.getElementById('status-counts');
  container.replaceChildren();
  ['safe', 'warning', 'danger'].forEach((status) => {
    container.appendChild(makeElement('span', `count-pill ${status}`, `${statusInfo[status].label}: ${counts[status]}`));
  });
  if (counts.neutral) {
    container.appendChild(makeElement('span', 'count-pill neutral', `Data tidak lengkap: ${counts.neutral}`));
  }
  container.appendChild(makeElement('span', 'count-pill neutral', `Tidak aktif: ${counts.offline}`));
}

function renderSensors(sensors) {
  sensorGrid.replaceChildren();
  sensorGrid.setAttribute('aria-busy', 'false');
  const live = sensors.filter((s) => isLive(sensorTime(s)));
  renderRingSummary(live.length ? live : sensors);
  renderCounts(sensors);

  if (!sensors.length) {
    const label = activeSelection === 'ALL' ? 'Semua Kelompok' : activeSelection;
    sensorGrid.appendChild(makeElement('div', 'empty-state', `Belum ada data sensor untuk ${label}.`));
    return;
  }

  sensors.forEach((sensor) => {
    const time = sensorTime(sensor);
    const isOn = isLive(time);
    const card = makeElement('article', `sensor-card${isOn ? '' : ' is-offline'}`);
    const header = makeElement('div', 'sensor-card-header');
    const details = makeElement('div', 'sensor-details');
    const name = makeElement('div', 'sensor-id', `${sensor.wilayah || 'Wilayah'} · ${sensor.sensor_id || 'Sensor'}`);
    const date = makeElement('div', 'sensor-time');
    date.dataset.ageTime = time === null ? '' : String(time);
    date.dataset.ageRaw = sensor.waktu || '';
    date.textContent = `${formatAge(time)} · ${formatDate(sensor.waktu)}`;

    const badge = makeElement('span', `live-badge ${isOn ? 'on' : 'off'}`);
    badge.dataset.liveTime = time === null ? '' : String(time);
    badge.appendChild(makeElement('span', '', isOn ? 'Aktif' : 'Tidak aktif'));

    const side = makeElement('div', 'sensor-side');
    side.append(badge, createStatusPill(getOverallStatus(sensor)));

    const gauges = makeElement('div', 'gauge-grid');
    details.append(name, date);
    header.append(details, side);
    metricOrder.forEach((metric) => gauges.appendChild(createGauge(metric, sensor[metric])));
    card.append(header, gauges);
    sensorGrid.appendChild(card);
  });
}

function renderDetail() {
  renderSensors(getSelectedSensors());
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

function historyColumnCount() {
  return isOwner ? 9 : 8;
}

function updateSelectionUI(pageRecords) {
  const count = selectedIds.size;
  deleteSelectedButton.hidden = !isOwner;
  selectColHead.hidden = !isOwner;
  deleteSelectedButton.disabled = count === 0 || deletingHistory;
  deleteSelectedLabel.textContent = count > 0 ? `Hapus terpilih (${count})` : 'Hapus terpilih';

  const pageIds = (pageRecords || []).map((record) => Number(record.id)).filter(Number.isFinite);
  const selectedOnPage = pageIds.filter((id) => selectedIds.has(id)).length;
  selectAllBox.disabled = pageIds.length === 0;
  selectAllBox.checked = pageIds.length > 0 && selectedOnPage === pageIds.length;
  selectAllBox.indeterminate = selectedOnPage > 0 && selectedOnPage < pageIds.length;
}

function currentPageRecords() {
  const start = historyPage * pageSize;
  return historyRecords.slice(start, start + pageSize);
}

function renderHistory() {
  // Buang pilihan untuk rekaman yang sudah tidak ada di daftar
  const existingIds = new Set(historyRecords.map((record) => Number(record.id)));
  Array.from(selectedIds).forEach((id) => { if (!existingIds.has(id)) selectedIds.delete(id); });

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
    cell.colSpan = historyColumnCount();
    row.appendChild(cell);
    historyBody.appendChild(row);
    updateSelectionUI([]);
    return;
  }

  pageRecords.forEach((record) => {
    const row = makeElement('tr');
    const recordId = Number(record.id);
    if (isOwner) {
      const checkCell = makeElement('td', 'select-col');
      const checkbox = makeElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selectedIds.has(recordId);
      checkbox.disabled = !Number.isFinite(recordId);
      checkbox.setAttribute('aria-label', `Pilih rekaman ${formatDate(record.waktu)} ${record.sensor_id || ''}`.trim());
      row.classList.toggle('is-picked', checkbox.checked);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedIds.add(recordId);
        else selectedIds.delete(recordId);
        row.classList.toggle('is-picked', checkbox.checked);
        updateSelectionUI(currentPageRecords());
      });
      checkCell.appendChild(checkbox);
      row.appendChild(checkCell);
    }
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
  updateSelectionUI(pageRecords);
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
  const live = sensors.filter((s) => isLive(sensorTime(s)));
  const known = live
    .map((sensor) => ({ sensor, status: getOverallStatus(sensor) }))
    .filter((item) => item.status !== 'neutral');

  let overall = 'neutral';
  let headline = 'Belum ada data sensor';
  let note = 'Belum ada pembacaan sensor yang dapat dinilai untuk pilihan ini.';

  if (sensors.length && !live.length) {
    const times = sensors.map(sensorTime).filter((t) => t !== null);
    headline = 'Sensor TIDAK AKTIF';
    note = `Tidak ada data baru. Data terakhir ${formatAge(times.length ? Math.max(...times) : null)}.`;
  } else if (known.length) {
    overall = worstStatus(known.map((item) => item.status));
    headline = { danger: 'Kondisi BAHAYA', warning: 'Kondisi WASPADA', safe: 'Kondisi AMAN' }[overall];
    note = 'Semua parameter suhu, kelembapan, asap, dan kualitas udara dalam batas aman.';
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
  head.append(makeElement('span', 'toast-icon', overall === 'safe' ? '✓' : overall === 'neutral' ? '–' : '!'));
  const titles = makeElement('div', 'toast-titles');
  const subtitle = sensors.length ? `${label} · ${live.length}/${sensors.length} sensor aktif` : label;
  titles.append(makeElement('strong', '', headline), makeElement('span', '', subtitle));
  const close = makeElement('button', 'toast-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Tutup notifikasi');
  close.addEventListener('click', () => dismissToast(toast));
  head.append(titles, close);
  toast.appendChild(head);

  const body = makeElement('div', 'toast-body');
  if (details.length) {
    const list = makeElement('ul');
    details.slice(0, 4).forEach((item) => list.appendChild(makeElement('li', item.status, item.text)));
    if (details.length > 4) list.appendChild(makeElement('li', 'more', `+${details.length - 4} parameter lainnya`));
    body.appendChild(list);
  } else {
    body.textContent = note;
  }
  toast.appendChild(body);

  const bar = makeElement('div', 'toast-bar');
  bar.style.animationDuration = `${TOAST_DURATION}ms`;
  toast.appendChild(bar);

  stack.appendChild(toast);
  toastTimer = window.setTimeout(() => dismissToast(toast), TOAST_DURATION);
}

function syncSelectionUI() {
  const buttons = [allButton, ...KELOMPOK_LIST.map((name) => groupRefs[name].card)];
  buttons.forEach((btn) => {
    const isSelected = btn.dataset.kelompok === activeSelection;
    btn.classList.toggle('is-selected', isSelected);
    btn.setAttribute('aria-pressed', String(isSelected));
  });
  selectedRegionEl.textContent = activeSelection === 'ALL' ? 'Semua Kelompok' : activeSelection;
  downloadLink.href = `/api/download?${getQueryParam()}`;
}

function selectGroup(name, notify) {
  activeSelection = name;
  historyPage = 0;
  selectedIds.clear();
  syncSelectionUI();
  renderDetail();
  if (notify && dataLoaded) showStatusPopup(getSelectedSensors());
  loadHistory();
}

function stampUpdated() {
  lastUpdated.textContent = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date());
}

async function loadHistory(silent = false, showErrors = false) {
  requestVersion += 1;
  const currentRequest = requestVersion;

  if (!silent) {
    dashboardError.hidden = true;
    historyRecords = [];
    historyBody.replaceChildren();
    const row = makeElement('tr');
    const cell = makeElement('td', 'table-empty', 'Memuat riwayat...');
    cell.colSpan = historyColumnCount();
    row.appendChild(cell);
    historyBody.appendChild(row);
  }

  try {
    const records = await fetchJson(`/api/history?${getQueryParam()}`);
    if (currentRequest !== requestVersion) return;
    historyRecords = Array.isArray(records) ? records : [];
    renderHistory();
    requestAnimationFrame(() => renderChart());
    lastHistoryReload = Date.now();
    historyUpdated.textContent = `Diperbarui ${new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date())}`;
  } catch (error) {
    if (currentRequest !== requestVersion || (silent && !showErrors)) return;
    if (!silent) {
      historyBody.replaceChildren();
      renderChart();
    }
    dashboardError.textContent = error.message || 'Terjadi kesalahan saat memuat riwayat.';
    dashboardError.hidden = false;
  }
}

async function refreshLatest() {
  try {
    const sensors = await fetchJson(`/api/sensor?kelompok=${encodeURIComponent(KELOMPOK_LIST.join(','))}`);
    allSensors = Array.isArray(sensors) ? sensors : [];
    const firstLoad = !dataLoaded;
    dataLoaded = true;
    evaluateGroups();
    renderDetail();
    setConnection(true);
    stampUpdated();
    if (!firstLoad && Date.now() - lastHistoryReload >= HISTORY_RELOAD_MS) await loadHistory(true);
  } catch (error) {
    setConnection(false);
    if (!dataLoaded) {
      sensorGrid.setAttribute('aria-busy', 'false');
      sensorGrid.replaceChildren(makeElement('div', 'empty-state', 'Data belum dapat dimuat. Periksa koneksi dan database.'));
      dashboardError.textContent = error.message || 'Terjadi kesalahan saat memuat dashboard.';
      dashboardError.hidden = false;
    }
  }
}

async function loadSessionInfo() {
  try {
    const session = await fetchJson('/api/session');
    if (session && session.nama) {
      if (userBadge) userBadge.textContent = session.nama;
      if (userAvatar) userAvatar.textContent = session.nama.trim().charAt(0).toUpperCase() || 'A';
    }
    // Menu Setting hanya tampil untuk owner (server tetap memeriksa ulang)
    const settingLink = document.getElementById('nav-setting');
    if (settingLink && session && session.role === 'owner') settingLink.hidden = false;
    // Pilih & hapus riwayat hanya untuk owner (server tetap memeriksa ulang)
    isOwner = Boolean(session && session.role === 'owner');
    if (isOwner) renderHistory();
  } catch (error) {
    // Redirect ditangani fetchJson
  }
}

allButton.addEventListener('click', () => selectGroup('ALL', true));

// Pilih semua rekaman di halaman yang sedang tampil
selectAllBox.addEventListener('change', () => {
  currentPageRecords().forEach((record) => {
    const id = Number(record.id);
    if (!Number.isFinite(id)) return;
    if (selectAllBox.checked) selectedIds.add(id);
    else selectedIds.delete(id);
  });
  // Perbarui centang langsung di baris tanpa menggambar ulang tabel (fokus keyboard tetap)
  historyBody.querySelectorAll('tr').forEach((row) => {
    const box = row.querySelector('input[type="checkbox"]');
    if (!box) return;
    box.checked = selectAllBox.checked && !box.disabled;
    row.classList.toggle('is-picked', box.checked);
  });
  updateSelectionUI(currentPageRecords());
});

// Hapus rekaman yang dicentang
deleteSelectedButton.addEventListener('click', async () => {
  const ids = Array.from(selectedIds);
  if (!ids.length || deletingHistory) return;
  const noun = ids.length === 1 ? '1 rekaman' : `${ids.length} rekaman`;
  if (!window.confirm(`Hapus ${noun} terpilih dari riwayat?\nData yang dihapus tidak bisa dikembalikan.`)) return;

  deletingHistory = true;
  deleteSelectedButton.disabled = true;
  deleteSelectedLabel.textContent = 'Menghapus...';
  try {
    const response = await fetch('/api/history', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ids })
    });
    if (response.status === 401) {
      window.location.assign('/login');
      return;
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Permintaan gagal (${response.status}).`);

    selectedIds.clear();
    dashboardError.hidden = true;
    historyUpdated.textContent = `${Number(result.deleted || 0).toLocaleString('id-ID')} rekaman dihapus`;
    await Promise.all([refreshLatest(), loadHistory(true, true)]);
  } catch (error) {
    dashboardError.textContent = error.message || 'Rekaman belum dapat dihapus.';
    dashboardError.hidden = false;
  } finally {
    deletingHistory = false;
    updateSelectionUI(currentPageRecords());
  }
});

// Tombol refresh riwayat: muat ulang riwayat + pembacaan terbaru tanpa mengosongkan tabel
refreshHistoryButton.addEventListener('click', async () => {
  if (refreshHistoryButton.disabled) return;
  refreshHistoryButton.disabled = true;
  refreshHistoryButton.classList.add('is-loading');
  dashboardError.hidden = true;
  try {
    await Promise.all([refreshLatest(), loadHistory(true, true)]);
  } finally {
    refreshHistoryButton.classList.remove('is-loading');
    refreshHistoryButton.disabled = false;
  }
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

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshLatest();
});

buildGroupCards();
evaluateGroups();
syncSelectionUI();
loadSessionInfo();
refreshLatest();
loadHistory();
window.setInterval(refreshLatest, POLL_MS);
// Tiap detik: perbarui "x detik lalu" dan deteksi sensor yang berhenti mengirim
window.setInterval(() => {
  evaluateGroups();
  refreshLiveLabels();
}, 1000);