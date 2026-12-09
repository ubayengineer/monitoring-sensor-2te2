const FALLBACK_REGION_METADATA = {
  'Balikpapan Utara': {
    name: 'Balikpapan Utara',
    lat: -1.1985,
    lon: 116.8635,
    bbox: [116.8135, -1.2485, 116.9135, -1.1485],
    coverage: 'Kawasan Karang Joang, Batu Ampar, Gunung Samarinda, dan Graha Indah'
  },
  'Balikpapan Selatan': {
    name: 'Balikpapan Selatan',
    lat: -1.2667,
    lon: 116.8858,
    bbox: [116.8358, -1.3167, 116.9358, -1.2167],
    coverage: 'Kawasan Sepinggan, Damai Bahagia, Sungai Nangka, dan Gunung Bahagia'
  },
  'Balikpapan Timur': {
    name: 'Balikpapan Timur',
    lat: -1.2336,
    lon: 116.9685,
    bbox: [116.9185, -1.2836, 117.0185, -1.1836],
    coverage: 'Kawasan Manggar, Lamaru, Teritip, dan pesisir timur Balikpapan'
  },
  'Balikpapan Barat': {
    name: 'Balikpapan Barat',
    lat: -1.2361,
    lon: 116.8128,
    bbox: [116.7628, -1.2861, 116.8628, -1.1861],
    coverage: 'Kawasan Baru Ilir, Baru Tengah, Kariangau, dan Margasari'
  },
  'Balikpapan Tengah': {
    name: 'Balikpapan Tengah',
    lat: -1.2519,
    lon: 116.8469,
    bbox: [116.7969, -1.3019, 116.8969, -1.2019],
    coverage: 'Kawasan Gunung Sari Ilir, Karang Jati, Karang Rejo, dan Mekar Sari'
  },
  'Balikpapan Kota': {
    name: 'Balikpapan Kota',
    lat: -1.2756,
    lon: 116.8389,
    bbox: [116.7889, -1.3256, 116.8889, -1.2256],
    coverage: 'Kawasan Klandasan Ilir, Klandasan Ulu, Prapatan, dan Telaga Sari'
  }
};

let regionMetadata = { ...FALLBACK_REGION_METADATA };

const menuOpenButton = document.getElementById('menu-open');
const menuCloseButton = document.getElementById('menu-close');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const lokasiToggle = document.getElementById('lokasi-toggle');
const lokasiSubmenu = document.getElementById('lokasi-submenu');
const mobileMedia = window.matchMedia('(max-width: 960px)');

function syncSidebarA11y() {
  if (!sidebar) return;
  const isMobile = mobileMedia.matches;
  const isOpen = document.body.classList.contains('menu-open');
  if (isMobile) {
    sidebar.setAttribute('aria-hidden', String(!isOpen));
    sidebar.inert = !isOpen;
  } else {
    sidebar.removeAttribute('aria-hidden');
    sidebar.inert = false;
    document.body.classList.remove('menu-open');
    if (menuOpenButton) menuOpenButton.setAttribute('aria-expanded', 'false');
  }
}

function setMenuOpen(isOpen) {
  if (!mobileMedia.matches) return;
  document.body.classList.toggle('menu-open', isOpen);
  if (menuOpenButton) menuOpenButton.setAttribute('aria-expanded', String(isOpen));
  syncSidebarA11y();
  if (isOpen && menuCloseButton) menuCloseButton.focus();
  else if (!isOpen && menuOpenButton) menuOpenButton.focus();
}

function setLokasiOpen(isOpen) {
  if (!lokasiToggle || !lokasiSubmenu) return;
  lokasiToggle.setAttribute('aria-expanded', String(isOpen));
  lokasiSubmenu.hidden = !isOpen;
}

if (menuOpenButton) menuOpenButton.addEventListener('click', () => setMenuOpen(true));
if (menuCloseButton) menuCloseButton.addEventListener('click', () => setMenuOpen(false));
if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', () => setMenuOpen(false));
if (lokasiToggle) {
  lokasiToggle.addEventListener('click', () => {
    const currentlyOpen = lokasiToggle.getAttribute('aria-expanded') === 'true';
    setLokasiOpen(!currentlyOpen);
  });
}

mobileMedia.addEventListener('change', syncSidebarA11y);
syncSidebarA11y();

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) {
    setMenuOpen(false);
  }
});

function selectRegionOnHome(regionName, options = { scroll: false }) {
  const info = regionMetadata[regionName];
  if (!info) return;

  const mapFrame = document.getElementById('region-map-frame');
  const mapBadge = document.getElementById('map-region-badge');
  const mapName = document.getElementById('map-region-name');
  const mapCoords = document.getElementById('map-region-coords');
  const mapCoverage = document.getElementById('map-region-coverage');
  const mapDashboardLink = document.getElementById('map-dashboard-link');
  const mapExternalLink = document.getElementById('map-external-link');

  if (mapFrame) {
    const [minLon, minLat, maxLon, maxLat] = info.bbox;
    const bboxParam = encodeURIComponent(`${minLon},${minLat},${maxLon},${maxLat}`);
    const markerParam = encodeURIComponent(`${info.lat},${info.lon}`);
    mapFrame.src = `https://www.openstreetmap.org/export/embed.html?bbox=${bboxParam}&layer=mapnik&marker=${markerParam}`;
    mapFrame.title = `Peta OpenStreetMap ${info.name}`;
  }
  if (mapBadge) mapBadge.textContent = info.name;
  if (mapName) mapName.textContent = info.name;
  if (mapCoords) mapCoords.textContent = `${info.lat.toFixed(4)}, ${info.lon.toFixed(4)}`;
  if (mapCoverage) mapCoverage.textContent = info.coverage;
  if (mapDashboardLink) {
    mapDashboardLink.href = `/dashboard?wilayah=${encodeURIComponent(info.name)}`;
  }
  if (mapExternalLink) {
    mapExternalLink.href = `https://www.openstreetmap.org/?mlat=${info.lat}&mlon=${info.lon}#map=13/${info.lat}/${info.lon}`;
  }

  document.querySelectorAll('#landing-region-pills .region-pill').forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.region === regionName);
  });
  document.querySelectorAll('#lokasi-submenu .submenu-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.region === regionName);
  });

  if (options.scroll) {
    const mapSection = document.getElementById('lokasi-sensor');
    if (mapSection) mapSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

document.querySelectorAll('#landing-region-pills .region-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    selectRegionOnHome(pill.dataset.region);
    setLokasiOpen(true);
  });
});

document.querySelectorAll('#lokasi-submenu .submenu-link').forEach((link) => {
  link.addEventListener('click', (event) => {
    const isHomePage = document.body.dataset.page === 'home';
    if (isHomePage) {
      event.preventDefault();
      selectRegionOnHome(link.dataset.region, { scroll: true });
      setMenuOpen(false);
    }
  });
});

async function initLandingRegions() {
  try {
    const response = await fetch('/api/public/regions');
    if (response.ok) {
      const payload = await response.json();
      if (payload && payload.metadata) {
        regionMetadata = payload.metadata;
      }
    }
  } catch (error) {
    // Keep fallback metadata
  }

  const params = new URLSearchParams(window.location.search);
  const requested = params.get('wilayah');
  if (requested && regionMetadata[requested]) {
    setLokasiOpen(true);
    selectRegionOnHome(requested, { scroll: false });
  } else if (document.body.dataset.page === 'home') {
    selectRegionOnHome('Balikpapan Utara', { scroll: false });
  }
}

initLandingRegions();
