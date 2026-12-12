import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PublicLayout, REGIONS, usePageStyle } from '../common';

const regionDescriptions = [
  'Karang Joang, Batu Ampar, Gunung Samarinda, dan Graha Indah.',
  'Sepinggan, Damai Bahagia, Sungai Nangka, dan Gunung Bahagia.',
  'Manggar, Lamaru, Teritip, dan koridor pesisir timur Balikpapan.',
  'Baru Ilir, Baru Tengah, Kariangau, dan Margasari.',
  'Gunung Sari Ilir, Karang Jati, Karang Rejo, dan Mekar Sari.',
  'Klandasan Ilir, Klandasan Ulu, Prapatan, dan Telaga Sari.'
];

export default function Home() {
  usePageStyle(['/css/styles.css'], 'SensorTE2 — Pemantauan Sensor Balikpapan');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedRegion = searchParams.get('wilayah');
  const region = REGIONS.includes(requestedRegion) ? requestedRegion : REGIONS[0];
  const mapUrl = `https://maps.google.com/maps?q=${encodeURIComponent(`${region}, Balikpapan`)}&z=13&output=embed`;

  return (
    <PublicLayout page="home">
      <section className="hero" id="beranda" aria-labelledby="hero-title">
        <div className="hero-content">
          <div className="eyebrow"><span className="eyebrow-line" />Kenali SensorTE2</div>
          <h1 id="hero-title">Pantau lingkungan <span>Kota Balikpapan.</span></h1>
          <p>SensorTE2 mengumpulkan data suhu, kelembapan, gas/asap, dan debu PM2.5 dari titik pemantauan yang direncanakan di enam kecamatan Balikpapan.</p>
          <Link className="topbar-login" to="/login">Buka Dashboard &rarr;</Link>
        </div>
      </section>

      <section className="intro-section" id="tentang" aria-labelledby="about-title">
        <div>
          <p className="section-kicker">Tentang SensorTE2</p>
          <h2 id="about-title">Pemantauan lingkungan kota dalam satu sistem.</h2>
        </div>
        <p className="intro-copy">SensorTE2 memantau kondisi lingkungan di Kota Balikpapan melalui sensor yang ditempatkan pada titik-titik yang telah direncanakan, termasuk rumah masing-masing kelompok proyek. Data dari berbagai lokasi dirangkum agar kondisi enam kecamatan dapat dipantau melalui satu dashboard.</p>
      </section>

      <section className="feature-grid" aria-label="Informasi yang dipantau">
        <article className="feature-card">
          <span className="feature-icon amber" aria-hidden="true">℃</span>
          <h3>Suhu</h3><p>Temperatur udara yang dibaca sensor di lokasi pemantauan.</p>
        </article>
        <article className="feature-card">
          <span className="feature-icon teal" aria-hidden="true">%</span>
          <h3>Kelembapan</h3><p>Kadar uap air di udara dalam satuan persen.</p>
        </article>
        <article className="feature-card">
          <span className="feature-icon red" aria-hidden="true">♨</span>
          <h3>Gas / Asap</h3><p>Pembacaan sensor MQ-2 pada skala yang dikirim firmware.</p>
        </article>
        <article className="feature-card">
          <span className="feature-icon green" aria-hidden="true">≋</span>
          <h3>Debu PM2.5</h3><p>Estimasi partikel debu dari sensor GP2Y1010.</p>
        </article>
      </section>

      <section className="portfolio-section" aria-labelledby="regions-title">
        <div className="section-heading">
          <div><p className="section-kicker">Cakupan Pemantauan</p><h2 id="regions-title">Enam wilayah Balikpapan</h2></div>
          <Link className="topbar-login" to="/portofolio">Lihat portofolio &rarr;</Link>
        </div>
        <div className="kecamatan-grid">
          {REGIONS.map((name, index) => (
            <article className="kecamatan-card" key={name}>
              <div><p className="section-kicker">Wilayah {String(index + 1).padStart(2, '0')}</p><h3>{name}</h3><p>Pemantauan area {regionDescriptions[index]}</p></div>
              <div className="kecamatan-card-links">
                <a href={`/?wilayah=${encodeURIComponent(name)}#lokasi-sensor`}>Lihat Peta</a>
                <Link to={`/dashboard?wilayah=${encodeURIComponent(name)}`}>Data &amp; Grafik &rarr;</Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="map-section" id="lokasi-sensor" aria-labelledby="map-title">
        <div className="section-heading">
          <div><p className="section-kicker">Peta Google</p><h2 id="map-title">Lokasi perangkat</h2></div>
          <label className="metric-select-label" htmlFor="map-region">Wilayah
            <select id="map-region" value={region} onChange={(event) => {
              const next = new URLSearchParams(searchParams);
              next.set('wilayah', event.target.value);
              navigate({ pathname: '/', search: `?${next.toString()}`, hash: '#lokasi-sensor' }, { replace: true });
            }}>
              {REGIONS.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </div>
        <p>Wilayah pemantauan: {REGIONS.join(', ')}.</p>
        <div className="map-card">
          <div className="map-canvas">
            <iframe title={`Google Maps lokasi sensor ${region}`} src={mapUrl} loading="lazy" referrerPolicy="no-referrer" />
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
