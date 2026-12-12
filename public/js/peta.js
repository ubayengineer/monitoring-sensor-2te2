// Peta lokasi alat di beranda: klik ikon untuk melihat tempat alat diletakkan
(function () {
  const mapEl = document.getElementById('peta');
  const messageEl = document.getElementById('peta-pesan');
  const legendEl = document.getElementById('peta-daftar');
  if (!mapEl) return;

  const DEFAULT_CENTER = [-1.2379, 116.8529]; // Balikpapan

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

  function buildPopup(item) {
    const box = el('div', 'popup');
    box.appendChild(el('span', 'popup-region', 'Alat ditempatkan di'));
    box.appendChild(el('h3', 'popup-title', item.nama_lokasi || item.wilayah));
    if (item.nama_lokasi) box.appendChild(el('p', 'popup-text', `Kelompok: ${item.wilayah}`));
    if (item.alamat) box.appendChild(el('p', 'popup-text', item.alamat));
    box.appendChild(el('p', 'popup-coord', `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}`));

    const link = el('a', 'popup-link', 'Buka di OpenStreetMap');
    link.href = `https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=18/${item.latitude}/${item.longitude}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    box.appendChild(link);
    return box;
  }

  const icon = L.divIcon({
    className: 'pin-wrap',
    html: '<span class="map-pin"></span>',
    iconSize: [34, 34],
    iconAnchor: [17, 34],
    popupAnchor: [0, -32]
  });

  async function load() {
    let items = [];
    try {
      const response = await fetch('/api/lokasi-publik', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('gagal');
      items = await response.json();
    } catch (error) {
      showMessage('Data lokasi alat belum dapat dimuat.');
      return;
    }

    if (!Array.isArray(items) || !items.length) {
      showMessage('Lokasi alat belum diatur oleh owner.');
      return;
    }

    showMessage('');
    legendEl.replaceChildren();
    const bounds = [];

    items.forEach((item) => {
      const lat = Number(item.latitude);
      const lng = Number(item.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      item.latitude = lat;
      item.longitude = lng;

      const marker = L.marker([lat, lng], { icon, title: item.nama_lokasi || item.wilayah, keyboard: true, alt: `Lokasi ${item.wilayah}` })
        .addTo(map)
        .bindPopup(buildPopup(item), { maxWidth: 280 });
      bounds.push([lat, lng]);

      const chip = el('button', 'legend-chip', item.wilayah);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        map.flyTo([lat, lng], Math.max(map.getZoom(), 16), { duration: 0.8 });
        map.once('moveend', () => marker.openPopup());
        mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      legendEl.appendChild(chip);
    });

    if (bounds.length === 1) map.setView(bounds[0], 16);
    else if (bounds.length > 1) map.fitBounds(bounds, { padding: [50, 50], maxZoom: 16 });
  }

  load();
})();