// Peta lokasi alat di beranda: klik ikon untuk melihat tempat alat diletakkan + statusnya (aktif / tidak aktif)
(function () {
  const mapEl = document.getElementById('peta');
  const messageEl = document.getElementById('peta-pesan');
  const legendEl = document.getElementById('peta-daftar');
  if (!mapEl) return;

  const DEFAULT_CENTER = [-1.2379, 116.8529]; // Balikpapan
  const REFRESH_MS = 15000;                   // status diperbarui tiap 15 detik

  const STATUS = {
    aktif: { label: 'Aktif', css: 'on' },
    tidak_aktif: { label: 'Tidak aktif', css: 'off' },
    belum_ada_data: { label: 'Belum ada data', css: 'none' }
  };

  function showMessage(text) {
    messageEl.textContent = text;
    messageEl.hidden = !text;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  if (typeof L === 'undefined') {
    showMessage('Peta tidak dapat dimuat. Periksa koneksi internet lalu muat ulang halaman.');
    return;
  }

  const map = L.map(mapEl, { scrollWheelZoom: false }).setView(DEFAULT_CENTER, 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
  }).addTo(map);

  // Zoom dengan scroll hanya aktif setelah peta diklik, supaya tidak mengganggu scroll halaman
  map.on('click', () => map.scrollWheelZoom.enable());
  map.on('mouseout', () => map.scrollWheelZoom.disable());

  function makeIcon(css) {
    return L.divIcon({
      className: 'pin-wrap',
      html: `<span class="map-pin ${css}"></span>`,
      iconSize: [34, 34],
      iconAnchor: [17, 34],
      popupAnchor: [0, -32]
    });
  }

  const ICONS = {
    aktif: makeIcon('on'),
    tidak_aktif: makeIcon('off'),
    belum_ada_data: makeIcon('none')
  };

  function statusOf(item) {
    return STATUS[item.status] ? item.status : 'belum_ada_data';
  }

  function formatAge(seconds) {
    if (seconds < 5) return 'baru saja';
    if (seconds < 60) return `${Math.floor(seconds)} detik lalu`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} menit lalu`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} jam lalu`;
    return `${Math.floor(hours / 24)} hari lalu`;
  }

  function buildPopup(item) {
    const status = statusOf(item);
    const box = el('div', 'popup');

    box.appendChild(el('span', `popup-status ${STATUS[status].css}`, STATUS[status].label));
    box.appendChild(el('h3', 'popup-title', item.nama_lokasi || item.wilayah));
    if (item.nama_lokasi) box.appendChild(el('p', 'popup-text', `Kelompok: ${item.wilayah}`));
    if (item.alamat) box.appendChild(el('p', 'popup-text', item.alamat));

    if (status === 'belum_ada_data') {
      box.appendChild(el('p', 'popup-meta', 'Alat belum pernah mengirim data.'));
    } else if (item.detik_lalu !== null && item.detik_lalu !== undefined) {
      const seconds = item.detik_lalu + (Date.now() - item.fetchedAt) / 1000;
      box.appendChild(el('p', 'popup-meta', `Data terakhir ${formatAge(seconds)} · ${item.sensor_aktif}/${item.sensor_total} sensor aktif`));
    }

    box.appendChild(el('p', 'popup-coord', `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}`));

    const link = el('a', 'popup-link', 'Buka di OpenStreetMap');
    link.href = `https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=18/${item.latitude}/${item.longitude}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    box.appendChild(link);
    return box;
  }

  const entries = new Map(); // wilayah -> { item, marker, chip }
  let hasFitted = false;

  function applyStatus(entry) {
    const status = statusOf(entry.item);
    entry.marker.setIcon(ICONS[status]);
    entry.chip.className = `legend-chip ${STATUS[status].css}`;
    entry.chip.title = STATUS[status].label;
    // Jika popup sedang terbuka, isinya ikut diperbarui
    if (entry.marker.isPopupOpen()) entry.marker.getPopup().setContent(buildPopup(entry.item));
  }

  function upsert(raw, fetchedAt) {
    const lat = Number(raw.latitude);
    const lng = Number(raw.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    const item = { ...raw, latitude: lat, longitude: lng, fetchedAt };

    let entry = entries.get(item.wilayah);
    if (entry) {
      entry.item = item;
      applyStatus(entry);
      return false;
    }

    const marker = L.marker([lat, lng], {
      icon: ICONS[statusOf(item)],
      title: item.nama_lokasi || item.wilayah,
      alt: `Lokasi ${item.wilayah}`,
      keyboard: true
    }).addTo(map);
    // Isi popup dibuat setiap kali dibuka, jadi "x detik lalu" selalu terbaru
    marker.bindPopup(() => buildPopup(entry.item), { maxWidth: 290 });

    const chip = el('button', 'legend-chip', item.wilayah);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      map.flyTo([entry.item.latitude, entry.item.longitude], Math.max(map.getZoom(), 16), { duration: 0.8 });
      map.once('moveend', () => marker.openPopup());
      mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    legendEl.appendChild(chip);

    entry = { item, marker, chip };
    entries.set(item.wilayah, entry);
    applyStatus(entry);
    return true;
  }

  async function load() {
    let items;
    try {
      const response = await fetch('/api/lokasi-publik', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!response.ok) throw new Error('gagal');
      items = await response.json();
    } catch (error) {
      if (!entries.size) showMessage('Data lokasi alat belum dapat dimuat.');
      return;
    }

    if (!Array.isArray(items) || !items.length) {
      if (!entries.size) showMessage('Lokasi alat belum diatur oleh owner.');
      return;
    }

    showMessage('');
    const fetchedAt = Date.now();
    let added = false;
    items.forEach((item) => { if (upsert(item, fetchedAt)) added = true; });

    // Sesuaikan zoom hanya saat marker baru muncul, supaya refresh tidak menggeser peta
    if (added && !hasFitted) {
      const points = Array.from(entries.values()).map((e) => [e.item.latitude, e.item.longitude]);
      if (points.length === 1) map.setView(points[0], 16);
      else map.fitBounds(points, { padding: [50, 50], maxZoom: 16 });
      hasFitted = true;
    }
  }

  load();
  window.setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
})();