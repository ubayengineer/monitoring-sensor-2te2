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
  usePageStyle(['/css/styles.css'], 'Sensorly — Pemantauan Sensor Kelas');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedRegion = searchParams.get('wilayah');
  const region = REGIONS.includes(requestedRegion) ? requestedRegion : REGIONS[0];
  const mapUrl = `https://maps.google.com/maps?q=${encodeURIComponent(`${region}, Balikpapan`)}&z=13&output=embed`;

  return (
    <PublicLayout page="home">
      <section className="hero" id="beranda" aria-labelledby="hero-title">
        <div className="hero-content">
          <div className="eyebrow"><span className="eyebrow-line" />Kenali Sensorly</div>
          <h1 id="hero-title">Lingkungan kelas yang lebih terpantau.</h1>
          <p>Sensorly membantu memantau suhu, asap, dan kondisi udara di lingkungan kelas. Semua informasi sensor dirancang agar mudah dipahami dan dapat diakses dalam satu tempat.</p>
          <Link className="topbar-login" to="/login">Buka Dashboard &rarr;</Link>
        </div>
      </section>

      <section className="intro-section" id="tentang" aria-labelledby="about-title">
        <div>
          <p className="section-kicker">Tentang Sensorly</p>
          <h2 id="about-title">Mengenal kondisi ruang belajar, lebih mudah.</h2>
        </div>
        <p className="intro-copy">Sensorly adalah sistem pemantauan sensor kelas. Sensor yang ditempatkan di area pemantauan mengirimkan pembacaan untuk membantu mengenali kondisi lingkungan. Beranda ini menjadi titik awal untuk mengenal sistem dan lokasi penempatan sensor.</p>
      </section>

      <section className="feature-grid" aria-label="Informasi yang dipantau">
        <article className="feature-card">
          <span className="feature-icon" aria-hidden="true">℃</span>
          <h3>Suhu</h3><p>Pembacaan suhu dari sensor di area kelas.</p>
        </article>
        <article className="feature-card">
          <span className="feature-icon amber" aria-hidden="true">♨</span>
          <h3>Asap</h3><p>Pemantauan pembacaan sensor asap di ruang kelas.</p>
        </article>
        <article className="feature-card">
          <span className="feature-icon blue" aria-hidden="true">≋</span>
          <h3>Udara</h3><p>Data sensor udara ditampilkan sebagai informasi pemantauan.</p>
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
                <Link to={`/dashboard?wilayah=${encodeURIComponent(name)}`}>Dashboard &rarr;</Link>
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
