const REGIONS = [
  'Balikpapan Utara',
  'Balikpapan Selatan',
  'Balikpapan Barat',
  'Balikpapan Tengah',
  'Balikpapan Kota'
];

const REGION_SET = new Set(REGIONS);

const REGION_METADATA = {
  'Balikpapan Utara': {
    name: 'Balikpapan Utara',
    shortName: 'Utara',
    lat: -1.1985,
    lon: 116.8635,
    bbox: [116.8135, -1.2485, 116.9135, -1.1485],
    coverage: 'Kawasan Karang Joang, Batu Ampar, Gunung Samarinda, dan Graha Indah',
    sensorCodePrefix: 'UTARA'
  },
  'Balikpapan Selatan': {
    name: 'Balikpapan Selatan',
    shortName: 'Selatan',
    lat: -1.2667,
    lon: 116.8858,
    bbox: [116.8358, -1.3167, 116.9358, -1.2167],
    coverage: 'Kawasan Sepinggan, Damai Bahagia, Sungai Nangka, dan Gunung Bahagia',
    sensorCodePrefix: 'SELATAN'
  },
  'Balikpapan Barat': {
    name: 'Balikpapan Barat',
    shortName: 'Barat',
    lat: -1.2361,
    lon: 116.8128,
    bbox: [116.7628, -1.2861, 116.8628, -1.1861],
    coverage: 'Kawasan Baru Ilir, Baru Tengah, Kariangau, dan Margasari',
    sensorCodePrefix: 'BARAT'
  },
  'Balikpapan Tengah': {
    name: 'Balikpapan Tengah',
    shortName: 'Tengah',
    lat: -1.2519,
    lon: 116.8469,
    bbox: [116.7969, -1.3019, 116.8969, -1.2019],
    coverage: 'Kawasan Gunung Sari Ilir, Karang Jati, Karang Rejo, dan Mekar Sari',
    sensorCodePrefix: 'TENGAH'
  },
  'Balikpapan Kota': {
    name: 'Balikpapan Kota',
    shortName: 'Kota',
    lat: -1.2756,
    lon: 116.8389,
    bbox: [116.7889, -1.3256, 116.8889, -1.2256],
    coverage: 'Kawasan Klandasan Ilir, Klandasan Ulu, Prapatan, dan Telaga Sari',
    sensorCodePrefix: 'KOTA'
  }
};

function getCanonicalRegion(wilayahValue) {
  if (typeof wilayahValue !== 'string') return null;
  const wilayah = wilayahValue.trim();
  return REGIONS.find((region) => wilayah === region || wilayah.startsWith(`${region} `)) || null;
}

module.exports = {
  REGIONS,
  REGION_SET,
  REGION_METADATA,
  getCanonicalRegion
};
