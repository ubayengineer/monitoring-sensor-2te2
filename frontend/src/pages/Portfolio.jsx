import { Link } from 'react-router-dom';
import { PublicLayout, REGIONS, usePageStyle } from '../common';

const capabilities = [
  {
    title: 'Integrasi MQTT & Penyimpanan Terstruktur',
    detail: <>Node sensor mempublikasikan payload JSON (<code>sensor_id</code>, <code>wilayah</code>, <code>suhu</code>, <code>kelembapan</code>, <code>asap</code>, <code>udara</code>) melalui broker MQTT dan divalidasi sebelum disimpan ke database.</>
  },
  {
    title: 'Proteksi Anti Brute Force & Bcrypt',
    detail: <>Login dilindungi penguncian bertahap, hashing bcrypt, cookie sesi <code>HttpOnly</code>, dan verifikasi Cloudflare Turnstile saat dikonfigurasi.</>
  },
  {
    title: 'Kontrol Akses User vs Admin',
    detail: <><strong>User</strong> memantau sensor dan riwayat. <strong>Admin</strong> dapat mengelola akun, membuka kunci login, meninjau log keamanan, menghapus rekaman, dan mengekspor CSV.</>
  },
  {
    title: 'Gauge Indikator & Grafik Riwayat',
    detail: <>Pembacaan terbaru ditampilkan dengan indikator Aman, Waspada, dan Bahaya, grafik tren per perangkat, serta tabel riwayat berhalaman.</>
  }
];

const descriptions = [
  'Karang Joang, Batu Ampar, Gunung Samarinda, dan Graha Indah.',
  'Sepinggan, Damai Bahagia, Sungai Nangka, dan Gunung Bahagia.',
  'Manggar, Lamaru, Teritip, dan koridor pesisir timur Balikpapan.',
  'Baru Ilir, Baru Tengah, Kariangau, dan Margasari.',
  'Gunung Sari Ilir, Karang Jati, Karang Rejo, dan Mekar Sari.',
  'Klandasan Ilir, Klandasan Ulu, Prapatan, dan Telaga Sari.'
];

export default function Portfolio() {
  usePageStyle(['/css/styles.css'], 'Portofolio — SensorTE2');

  return (
    <PublicLayout page="portfolio">
      <section className="portfolio-hero" aria-labelledby="portfolio-title">
        <div className="eyebrow"><span className="eyebrow-line" />Portofolio Proyek 2TE2</div>
        <h1 id="portfolio-title">Arsitektur &amp; cakupan jaringan sensor SensorTE2.</h1>
        <p>Titik pemantauan direncanakan di enam kecamatan Kota Balikpapan, termasuk rumah masing-masing kelompok proyek. Sensor mengirimkan data suhu, kelembapan, gas/asap berskala MQ-2, dan estimasi debu PM2.5 ke satu sistem dengan autentikasi aman serta pemisahan peran User &amp; Admin.</p>
      </section>

      <section className="portfolio-section" aria-labelledby="arch-title">
        <div className="section-heading"><div><p className="section-kicker">Komponen Utama</p><h2 id="arch-title">Kapabilitas Sistem</h2></div></div>
        <div className="portfolio-grid">
          {capabilities.map((item, index) => (
            <article className="portfolio-card" key={item.title}>
              <p className="section-kicker">{String(index + 1).padStart(2, '0')} · {['Telemetri IoT', 'Keamanan Login', 'Dashboard Terpisah', 'Visualisasi Data'][index]}</p>
              <h3>{item.title}</h3><p>{item.detail}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="portfolio-section" aria-labelledby="coverage-title">
        <div className="section-heading"><div><p className="section-kicker">Cakupan Kecamatan</p><h2 id="coverage-title">6 Wilayah Monitoring Balikpapan</h2></div></div>
        <div className="kecamatan-grid">
          {REGIONS.map((name, index) => (
            <article className="kecamatan-card" key={name}>
              <div><p className="section-kicker">Wilayah {String(index + 1).padStart(2, '0')}</p><h3>{name}</h3><p>Pemantauan area {descriptions[index]}</p></div>
              <div className="kecamatan-card-links">
                <Link to={`/?wilayah=${encodeURIComponent(name)}#lokasi-sensor`}>Lihat Peta</Link>
                <Link to={`/dashboard?wilayah=${encodeURIComponent(name)}`}>Dashboard &rarr;</Link>
              </div>
            </article>
          ))}
        </div>
      </section>
    </PublicLayout>
  );
}
