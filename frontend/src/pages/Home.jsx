import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PublicLayout, REGIONS, usePageStyle } from '../common';

const regionDescriptions = [
  'Karang Joang, Batu Ampar, Gunung Samarinda, dan Graha Indah.',
  'Sepinggan, Damai Bahagia, Sungai Nangka, dan Gunung Bahagia.',
  'Baru Ilir, Baru Tengah, Kariangau, dan Margasari.',
  'Gunung Sari Ilir, Karang Jati, Karang Rejo, dan Mekar Sari.',
  'Klandasan Ilir, Klandasan Ulu, Prapatan, dan Telaga Sari.'
];

const parameters = [
  {
    name: 'Suhu',
    className: 'temperature',
    description: 'Temperatur udara yang dibaca sensor pada titik pemantauan.',
    icon: <><path d="M14 14.76V5a2 2 0 0 0-4 0v9.76a4 4 0 1 0 4 0Z" /><path d="M12 11v7" /></>
  },
  {
    name: 'Kelembapan',
    className: 'humidity',
    description: 'Kadar uap air di udara dalam satuan persen.',
    icon: <><path d="M12 3.5S6 10 6 14a6 6 0 0 0 12 0c0-4-6-10.5-6-10.5Z" /><path d="M9.5 15a2.5 2.5 0 0 0 2.5 2.5" /></>
  },
  {
    name: 'Gas / Asap',
    className: 'gas',
    description: 'Pembacaan sensor MQ-2 mengikuti skala dari firmware.',
    icon: <><path d="M12 21c4 0 7-2.7 7-6.3 0-2.8-1.6-4.4-3.5-6.2.1 2-1 3.1-1.8 3.7C13.7 8.6 12 5.7 9 3c.4 4-4 6.7-4 11.7C5 18.3 7.9 21 12 21Z" /><path d="M10 17.5c0-1.5 1-2.7 2-3.5 1.3 1 2 2 2 3.5a2 2 0 0 1-4 0Z" /></>
  },
  {
    name: 'Debu PM2.5',
    className: 'dust',
    description: 'Estimasi partikel debu dari sensor GP2Y1010.',
    icon: <><path d="M4 8h10a3 3 0 1 0-3-3" /><path d="M3 12h15a2.5 2.5 0 1 1-2.5 2.5" /><path d="M5 16h6a2 2 0 1 1-2 2" /></>
  }
];

export default function Home() {
  usePageStyle(['/css/styles.css'], 'SensorTE2 — Pemantauan Sensor Balikpapan');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedRegion = searchParams.get('wilayah');
  const region = REGIONS.includes(requestedRegion) ? requestedRegion : REGIONS[0];
  const regionIndex = REGIONS.indexOf(region);
  const mapUrl = `https://maps.google.com/maps?q=${encodeURIComponent(`${region}, Balikpapan`)}&z=13&output=embed`;

  function selectRegion(nextRegion) {
    const next = new URLSearchParams(searchParams);
    next.set('wilayah', nextRegion);
    navigate({ pathname: '/', search: `?${next.toString()}`, hash: '#lokasi-sensor' }, { replace: true });
  }

  return (
    <PublicLayout page="home">
      <section className="hero" id="beranda" aria-labelledby="hero-title">
        <h1 id="hero-title">Memantau lingkungan<br /><span>Kota Balikpapan</span></h1>
        <p>SensorTE2 merangkum suhu, kelembapan, gas/asap, dan debu PM2.5 dari titik pemantauan di lima kecamatan.</p>
      </section>

      <section className="cards" aria-label="Parameter yang dipantau">
        {parameters.map((parameter) => (
          <article className="card" key={parameter.name}>
            <span className={`card-icon ${parameter.className}`} aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{parameter.icon}</svg>
            </span>
            <h2>{parameter.name}</h2>
            <p>{parameter.description}</p>
          </article>
        ))}
      </section>

      <section className="map-section" id="lokasi-sensor" aria-labelledby="map-title">
        <div className="section-heading">
          <div>
            <p className="section-kicker">Cakupan Pemantauan</p>
            <h2 id="map-title">Lokasi perangkat</h2>
          </div>
          <span className="map-status">Google Maps · Balikpapan</span>
        </div>

        <div className="region-selector-pills" aria-label="Pilih kecamatan pada peta">
          {REGIONS.map((name) => (
            <button
              className={`region-pill ${region === name ? 'active' : ''}`}
              type="button"
              aria-pressed={region === name}
              key={name}
              onClick={() => selectRegion(name)}
            >
              {name.replace('Balikpapan ', '')}
            </button>
          ))}
        </div>

        <div className="map-card">
          <div className="map-canvas">
            <iframe title={`Google Maps lokasi sensor ${region}`} src={mapUrl} loading="lazy" referrerPolicy="no-referrer" />
          </div>
          <div className="map-details">
            <p className="section-kicker">Kecamatan {String(regionIndex + 1).padStart(2, '0')}</p>
            <h3>{region}</h3>
            <p>Peta area pemantauan sensor di sekitar {regionDescriptions[regionIndex]}</p>
            <div className="location-note">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" />
              </svg>
              <span>Lokasi perangkat ditempatkan pada titik yang telah direncanakan, termasuk rumah masing-masing kelompok proyek.</span>
            </div>
            <div className="map-actions">
              <Link className="map-dashboard-btn" to={`/dashboard?wilayah=${encodeURIComponent(region)}`}>Data &amp; Grafik <span aria-hidden="true">→</span></Link>
              <a className="map-link" href={`https://maps.google.com/maps?q=${encodeURIComponent(`${region}, Balikpapan`)}`} target="_blank" rel="noreferrer">Buka peta ↗</a>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
