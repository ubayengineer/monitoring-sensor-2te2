const KELOMPOK_LIST = [
  'Balikpapan Utara 1',
  'Balikpapan Utara 2',
  'Balikpapan Selatan',
  'Balikpapan Tengah',
  'Balikpapan Barat',
  'Balikpapan Kota 1',
  'Balikpapan Kota 2'
];

// ===== Elemen =====
const menuOpenButton = document.getElementById('menu-open');
const menuCloseButton = document.getElementById('menu-close');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const userBadge = document.getElementById('user-badge');
const userAvatar = document.getElementById('user-avatar');
const logoutButton = document.getElementById('logout-button');

const tabs = Array.from(document.querySelectorAll('.setting-tab'));
const panels = { akun: document.getElementById('panel-akun'), lokasi: document.getElementById('panel-lokasi') };

const akunForm = document.getElementById('akun-form');
const akunNama = document.getElementById('akun-nama');
const akunUsername = document.getElementById('akun-username');
const akunPassword = document.getElementById('akun-password');
const akunPassword2 = document.getElementById('akun-password2');
const akunRole = document.getElementById('akun-role');
const akunToggle = document.getElementById('akun-toggle');
const akunNotice = document.getElementById('akun-notice');
const akunSubmit = document.getElementById('akun-submit');
const akunBody = document.getElementById('akun-body');
const akunCount = document.getElementById('akun-count');

const locationList = document.getElementById('location-list');
const lokasiForm = document.getElementById('lokasi-form');
const lokasiTitle = document.getElementById('lokasi-title');
const lokasiNama = document.getElementById('lokasi-nama');
const lokasiAlamat = document.getElementById('lokasi-alamat');
const lokasiLat = document.getElementById('lokasi-lat');
const lokasiLng = document.getElementById('lokasi-lng');
const lokasiGps = document.getElementById('lokasi-gps');
const lokasiNotice = document.getElementById('lokasi-notice');
const lokasiSubmit = document.getElementById('lokasi-submit');
const mapFrame = document.getElementById('map-frame');
const mapPlaceholder = document.getElementById('map-placeholder');
const mapLink = document.getElementById('map-link');

let locations = {};          // wilayah -> data lokasi tersimpan
let selectedWilayah = null;
let currentUserName = '';    // akun yang sedang login

// ===== Utilitas =====
function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

async function request(method, url, body) {
  const options = { method, headers: { Accept: 'application/json' }, cache: 'no-store' };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  if (response.status === 401) {
    window.location.assign('/login');
    throw new Error('Sesi login berakhir. Silakan login kembali.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Permintaan gagal (${response.status}).`);
  return result;
}

function showNotice(element, type, message) {
  element.className = `form-notice ${type}`;
  element.textContent = message;
  element.hidden = false;
}

function hideNotice(element) {
  element.hidden = true;
  element.textContent = '';
}

// ===== Sidebar =====
function setMenuOpen(isOpen) {
  document.body.classList.toggle('menu-open', isOpen);
  menuOpenButton.setAttribute('aria-expanded', String(isOpen));
  sidebar.setAttribute('aria-hidden', String(!isOpen));
  sidebar.inert = !isOpen;
  if (isOpen) menuCloseButton.focus();
  else menuOpenButton.focus();
}

menuOpenButton.addEventListener('click', () => setMenuOpen(true));
menuCloseButton.addEventListener('click', () => setMenuOpen(false));
sidebarBackdrop.addEventListener('click', () => setMenuOpen(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) setMenuOpen(false);
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await request('POST', '/api/logout');
    window.location.assign('/login');
  } catch (error) {
    logoutButton.disabled = false;
  }
});

// ===== Tab =====
function showPanel(name) {
  tabs.forEach((tab) => {
    const selected = tab.dataset.panel === name;
    tab.classList.toggle('is-selected', selected);
    tab.setAttribute('aria-selected', String(selected));
  });
  Object.entries(panels).forEach(([key, panel]) => { panel.hidden = key !== name; });
  try { history.replaceState(null, '', `#${name}`); } catch (error) { /* abaikan */ }
}

tabs.forEach((tab) => tab.addEventListener('click', () => showPanel(tab.dataset.panel)));

// ===== Akun =====
function renderAccounts(rows) {
  akunBody.replaceChildren();
  akunCount.textContent = `${rows.length} akun`;

  if (!rows.length) {
    const row = makeElement('tr');
    const cell = makeElement('td', 'table-empty', 'Belum ada akun.');
    cell.colSpan = 5;
    row.appendChild(cell);
    akunBody.appendChild(row);
    return;
  }

  rows.forEach((user) => {
    const row = makeElement('tr');
    row.appendChild(makeElement('td', '', user.nama || '—'));
    row.appendChild(makeElement('td', '', user.username || '—'));

    const roleCell = makeElement('td');
    roleCell.appendChild(makeElement('span', `role-badge${user.role === 'owner' ? ' owner' : ''}`, user.role === 'owner' ? 'Owner' : 'Pengguna'));
    row.appendChild(roleCell);

    const statusCell = makeElement('td');
    const approved = !user.status || user.status === 'Acc';
    statusCell.appendChild(makeElement('span', `role-badge${approved ? ' acc' : ''}`, approved ? 'Aktif' : user.status));
    row.appendChild(statusCell);

    const actionCell = makeElement('td', 'action-cell');
    const isSelf = user.nama === currentUserName || user.username === currentUserName;
    if (isSelf) {
      actionCell.appendChild(makeElement('span', 'self-tag', 'Akun Anda'));
    } else {
      const deleteButton = makeElement('button', 'btn-delete', 'Hapus');
      deleteButton.type = 'button';
      deleteButton.setAttribute('aria-label', `Hapus akun ${user.nama || user.username}`);
      deleteButton.addEventListener('click', () => deleteAccount(user, deleteButton));
      actionCell.appendChild(deleteButton);
    }
    row.appendChild(actionCell);
    akunBody.appendChild(row);
  });
}

async function deleteAccount(user, button) {
  const label = user.username || user.nama;
  if (!window.confirm(`Hapus akun "${label}"?\nAkun ini tidak akan bisa login lagi dan tindakan ini tidak bisa dibatalkan.`)) return;

  hideNotice(akunNotice);
  button.disabled = true;
  button.textContent = 'Menghapus...';
  try {
    await request('DELETE', '/api/akun', { nama: user.nama, username: user.username || null });
    showNotice(akunNotice, 'success', `Akun "${label}" berhasil dihapus.`);
    await loadAccounts();
  } catch (error) {
    showNotice(akunNotice, 'error', error.message);
    button.disabled = false;
    button.textContent = 'Hapus';
  }
}

async function loadAccounts() {
  try {
    renderAccounts(await request('GET', '/api/akun'));
  } catch (error) {
    akunBody.replaceChildren();
    const row = makeElement('tr');
    const cell = makeElement('td', 'table-empty', error.message);
    cell.colSpan = 5;
    row.appendChild(cell);
    akunBody.appendChild(row);
  }
}

akunToggle.addEventListener('click', () => {
  const show = akunPassword.type === 'password';
  akunPassword.type = show ? 'text' : 'password';
  akunPassword2.type = show ? 'text' : 'password';
  akunToggle.textContent = show ? 'Sembunyi' : 'Lihat';
  akunToggle.setAttribute('aria-pressed', String(show));
});

akunForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideNotice(akunNotice);

  const nama = akunNama.value.trim();
  const username = akunUsername.value.trim();
  const password = akunPassword.value;

  if (nama.length < 2) return showNotice(akunNotice, 'error', 'Nama lengkap minimal 2 karakter.');
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) {
    return showNotice(akunNotice, 'error', 'Username 3–30 karakter: huruf, angka, titik, garis bawah, atau strip.');
  }
  if (password.length < 8) return showNotice(akunNotice, 'error', 'Password minimal 8 karakter.');
  if (password !== akunPassword2.value) return showNotice(akunNotice, 'error', 'Ulangi password tidak sama.');

  akunSubmit.disabled = true;
  akunSubmit.textContent = 'Menyimpan...';
  try {
    const result = await request('POST', '/api/akun', { nama, username, password, role: akunRole.value });
    showNotice(akunNotice, 'success', `Akun "${result.username}" berhasil dibuat.`);
    akunForm.reset();
    await loadAccounts();
  } catch (error) {
    showNotice(akunNotice, 'error', error.message);
  } finally {
    akunSubmit.disabled = false;
    akunSubmit.textContent = 'Buat akun';
  }
});

// ===== Lokasi alat =====
function renderLocationList() {
  locationList.replaceChildren();
  KELOMPOK_LIST.forEach((wilayah) => {
    const data = locations[wilayah];
    const isSet = Boolean(data && (data.nama_lokasi || data.latitude !== null));
    const button = makeElement('button', `location-item${isSet ? ' is-set' : ''}${wilayah === selectedWilayah ? ' is-selected' : ''}`);
    button.type = 'button';
    button.dataset.wilayah = wilayah;

    const text = makeElement('span', 'location-text');
    text.append(
      makeElement('strong', '', wilayah),
      makeElement('small', '', isSet ? (data.nama_lokasi || `${data.latitude}, ${data.longitude}`) : 'Belum diatur')
    );
    button.append(makeElement('span', 'location-dot'), text);
    button.addEventListener('click', () => selectLocation(wilayah));
    locationList.appendChild(button);
  });
}

function parseCoordinate(value, min, max) {
  const text = String(value).trim().replace(',', '.');
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) && number >= min && number <= max ? number : NaN;
}

function updateMapPreview() {
  const lat = parseCoordinate(lokasiLat.value, -90, 90);
  const lng = parseCoordinate(lokasiLng.value, -180, 180);
  const valid = lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng);

  mapFrame.hidden = !valid;
  mapLink.hidden = !valid;
  mapPlaceholder.hidden = valid;

  if (!valid) {
    mapFrame.removeAttribute('src');
    return;
  }
  const bbox = [lng - 0.004, lat - 0.0025, lng + 0.004, lat + 0.0025].map((n) => n.toFixed(6)).join(',');
  mapFrame.src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(6)},${lng.toFixed(6)}`;
  mapLink.href = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=17/${lat.toFixed(6)}/${lng.toFixed(6)}`;
}

function selectLocation(wilayah) {
  selectedWilayah = wilayah;
  const data = locations[wilayah] || {};
  lokasiTitle.textContent = wilayah;
  lokasiNama.value = data.nama_lokasi || '';
  lokasiAlamat.value = data.alamat || '';
  lokasiLat.value = data.latitude === null || data.latitude === undefined ? '' : String(data.latitude);
  lokasiLng.value = data.longitude === null || data.longitude === undefined ? '' : String(data.longitude);
  lokasiSubmit.disabled = false;
  hideNotice(lokasiNotice);
  renderLocationList();
  updateMapPreview();
}

async function loadLocations() {
  try {
    const rows = await request('GET', '/api/lokasi');
    locations = {};
    rows.forEach((row) => { locations[row.wilayah] = row; });
  } catch (error) {
    showNotice(lokasiNotice, 'error', error.message);
  }
  renderLocationList();
}

[lokasiLat, lokasiLng].forEach((input) => input.addEventListener('input', updateMapPreview));

lokasiGps.addEventListener('click', () => {
  if (!selectedWilayah) return showNotice(lokasiNotice, 'error', 'Pilih kelompok terlebih dahulu.');
  if (!navigator.geolocation) return showNotice(lokasiNotice, 'error', 'Browser tidak mendukung deteksi lokasi.');
  lokasiGps.disabled = true;
  lokasiGps.textContent = 'Mencari lokasi...';
  navigator.geolocation.getCurrentPosition(
    (position) => {
      lokasiLat.value = position.coords.latitude.toFixed(6);
      lokasiLng.value = position.coords.longitude.toFixed(6);
      updateMapPreview();
      hideNotice(lokasiNotice);
      lokasiGps.disabled = false;
      lokasiGps.textContent = 'Gunakan lokasi saya saat ini';
    },
    () => {
      showNotice(lokasiNotice, 'error', 'Lokasi tidak dapat dibaca. Izinkan akses lokasi di browser atau isi koordinat manual.');
      lokasiGps.disabled = false;
      lokasiGps.textContent = 'Gunakan lokasi saya saat ini';
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

lokasiForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideNotice(lokasiNotice);
  if (!selectedWilayah) return showNotice(lokasiNotice, 'error', 'Pilih kelompok terlebih dahulu.');

  const lat = parseCoordinate(lokasiLat.value, -90, 90);
  const lng = parseCoordinate(lokasiLng.value, -180, 180);
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return showNotice(lokasiNotice, 'error', 'Koordinat tidak valid (latitude −90 s/d 90, longitude −180 s/d 180).');
  }
  if ((lat === null) !== (lng === null)) {
    return showNotice(lokasiNotice, 'error', 'Latitude dan longitude harus diisi bersamaan.');
  }

  lokasiSubmit.disabled = true;
  lokasiSubmit.textContent = 'Menyimpan...';
  try {
    const result = await request('PUT', `/api/lokasi/${encodeURIComponent(selectedWilayah)}`, {
      nama_lokasi: lokasiNama.value,
      alamat: lokasiAlamat.value,
      latitude: lat,
      longitude: lng
    });
    locations[selectedWilayah] = result;
    renderLocationList();
    showNotice(lokasiNotice, 'success', `Lokasi ${selectedWilayah} tersimpan.`);
  } catch (error) {
    showNotice(lokasiNotice, 'error', error.message);
  } finally {
    lokasiSubmit.disabled = false;
    lokasiSubmit.textContent = 'Simpan lokasi';
  }
});

// ===== Sesi =====
async function init() {
  try {
    const session = await request('GET', '/api/session');
    if (session.role !== 'owner') {
      window.location.replace('/dashboard');
      return;
    }
    currentUserName = session.nama;
    userBadge.textContent = session.nama;
    userAvatar.textContent = (session.nama || 'A').trim().charAt(0).toUpperCase() || 'A';
  } catch (error) {
    return;
  }

  showPanel(window.location.hash === '#lokasi' ? 'lokasi' : 'akun');
  loadAccounts();
  loadLocations();
}

renderLocationList();
init();