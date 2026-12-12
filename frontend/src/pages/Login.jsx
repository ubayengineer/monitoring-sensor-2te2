import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BrandMark, requestJson, usePageStyle } from '../common';

function formatSeconds(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes} menit ${String(seconds).padStart(2, '0')} detik` : `${seconds} detik`;
}

export default function Login() {
  usePageStyle(['/css/login.css'], 'Masuk — SensorTE2');
  const [searchParams] = useSearchParams();
  const widgetRef = useRef(null);
  const widgetIdRef = useRef(null);
  const [authInfo, setAuthInfo] = useState(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let script = null;

    requestJson('/api/auth-info')
      .then((info) => {
        if (!active) return;
        setAuthInfo(info);
        const siteKey = info.turnstile && info.turnstile.enabled && info.turnstile.siteKey;
        if (!siteKey) return;

        const renderWidget = () => {
          if (!active || !window.turnstile || !widgetRef.current) return;
          window.turnstile.ready(() => {
            if (!active || !widgetRef.current) return;
            widgetIdRef.current = window.turnstile.render(widgetRef.current, {
              sitekey: siteKey,
              action: 'login',
              callback: setToken,
              'expired-callback': () => setToken(''),
              'error-callback': () => {
                setToken('');
                setError('Verifikasi Cloudflare tidak dapat dimuat. Periksa koneksi lalu muat ulang halaman.');
              }
            });
          });
        };

        if (window.turnstile) {
          renderWidget();
        } else {
          script = document.querySelector('script[data-turnstile-widget]');
          if (!script) {
            script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.async = true;
            script.defer = true;
            script.dataset.turnstileWidget = 'true';
            document.head.appendChild(script);
          }
          script.addEventListener('load', renderWidget, { once: true });
          script.addEventListener('error', () => {
            if (active) setError('Verifikasi Cloudflare tidak dapat dimuat. Periksa koneksi lalu muat ulang halaman.');
          }, { once: true });
        }
      })
      .catch(() => {
        if (active) setAuthInfo(null);
      });

    return () => {
      active = false;
      if (widgetIdRef.current !== null && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      setLockoutSeconds((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds > 0]);

  useEffect(() => {
    const status = searchParams.get('status');
    if (status === 'suspended') {
      setError('Akun Anda berstatus ditangguhkan/ditolak. Hubungi administrator untuk peninjauan akun.');
    } else if (status === 'pending') {
      setError('Akun Anda masih berstatus Pending dan menunggu persetujuan administrator.');
    }
  }, [searchParams]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (lockoutSeconds > 0) return;
    if (authInfo?.turnstile?.enabled && !token) {
      setError('Selesaikan verifikasi Cloudflare sebelum login.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          nama: username,
          password,
          turnstileToken: token,
          next: searchParams.get('next') || ''
        })
      });
      const result = await response.json().catch(() => ({}));
      if (response.status === 429 && result.locked) {
        setLockoutSeconds(Math.max(1, Number(result.retryAfterSeconds) || 60));
        return;
      }
      if (!response.ok) throw new Error(result.error || 'Login tidak berhasil.');
      window.location.assign(result.redirectTo || '/dashboard');
    } catch (requestError) {
      setError(requestError.message || 'Tidak dapat terhubung ke server.');
    } finally {
      setBusy(false);
      if (window.turnstile && widgetIdRef.current !== null) {
        window.turnstile.reset(widgetIdRef.current);
        setToken('');
      }
    }
  }

  return (
    <div className="login-layout">
      <section className="login-intro">
        <Link className="brand" to="/"><BrandMark />SensorTE2</Link>
        <div className="intro-copy">
          <p className="eyebrow">Pemantauan Lingkungan</p>
          <h1>Data sensor dalam satu ruang kendali.</h1>
          <p>Masuk untuk melihat kondisi sensor terbaru, grafik perkembangan, dan riwayat pembacaan sesuai akses akun Anda.</p>
        </div>
        <div className="intro-caption"><span className="pulse-dot" />Monitoring sensor Balikpapan</div>
      </section>

      <section className="login-side">
        <Link className="back-home" to="/"><span aria-hidden="true">←</span>Kembali ke beranda</Link>
        <div className="login-card">
          <div className="login-icon" aria-hidden="true">↗</div>
          <p className="card-eyebrow">Akses Aman</p>
          <h2>Selamat datang</h2>
          <p className="card-description">Masukkan akun Anda untuk melanjutkan ke dashboard.</p>
          <div className="security-badge" id="security-policy-note">
            <span aria-hidden="true">⛨</span>
            <span>{authInfo?.antiBruteForce
              ? `Proteksi anti brute force aktif: maksimal ${authInfo.antiBruteForce.maxAccountFailures} percobaan gagal per ${authInfo.antiBruteForce.windowMinutes} menit sebelum dikunci sementara.`
              : 'Login dilindungi pembatasan percobaan dan sesi aman.'}</span>
          </div>
          <form onSubmit={submit}>
            <label htmlFor="nama">Nama pengguna</label>
            <input id="nama" name="nama" type="text" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required />
            <label className="password-label" htmlFor="password">Password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            {authInfo?.turnstile?.enabled && (
              <div className="turnstile-container"><div ref={widgetRef} /></div>
            )}
            {error && <p className="login-error" role="alert">{error}</p>}
            {lockoutSeconds > 0 && (
              <p className="login-lockout" role="status">Login dikunci sementara oleh proteksi anti brute force. Silakan coba lagi dalam {formatSeconds(lockoutSeconds)}.</p>
            )}
            <button className="login-button" type="submit" disabled={busy || lockoutSeconds > 0}>
              {busy ? 'Memeriksa...' : 'Masuk ke Dashboard'}<span aria-hidden="true">→</span>
            </button>
          </form>
          <p className="login-footnote">
            {authInfo?.localDemoMode
              ? 'Mode penyimpanan lokal aktif (tanpa MySQL). Akun demo tersedia: admin & user (lihat README.md).'
              : 'Akses dashboard diberikan sesuai peran akun yang telah disetujui.'}
          </p>
        </div>
        <p className="copyright">SensorTE2 · Monitoring Sensor Kota Balikpapan</p>
      </section>
    </div>
  );
}
