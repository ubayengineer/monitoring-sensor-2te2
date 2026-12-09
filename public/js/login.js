const loginForm = document.getElementById('login-form');
const loginButton = document.getElementById('login-button');
const loginError = document.getElementById('login-error');
const loginLockout = document.getElementById('login-lockout');
const securityPolicyNote = document.getElementById('security-policy-note');
const loginFootnote = document.getElementById('login-footnote');

const urlParams = new URLSearchParams(window.location.search);
let lockoutTimer = null;

const accountStatus = urlParams.get('status');
if (accountStatus === 'suspended') {
  loginError.textContent = 'Akun Anda berstatus ditangguhkan/ditolak. Hubungi administrator untuk peninjauan akun.';
  loginError.hidden = false;
} else if (accountStatus === 'pending') {
  loginError.textContent = 'Akun Anda masih berstatus Pending dan menunggu persetujuan administrator.';
  loginError.hidden = false;
}

function clearLockoutTimer() {
  if (lockoutTimer) {
    window.clearInterval(lockoutTimer);
    lockoutTimer = null;
  }
}

function formatSeconds(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) return `${seconds} detik`;
  return `${minutes} menit ${String(seconds).padStart(2, '0')} detik`;
}

function startLockoutCountdown(seconds, baseMessage) {
  clearLockoutTimer();
  let remaining = Math.max(1, Number(seconds) || 60);
  loginError.hidden = true;
  loginLockout.hidden = false;
  loginButton.disabled = true;

  const render = () => {
    loginLockout.textContent = `${baseMessage} Silakan coba lagi dalam ${formatSeconds(remaining)}.`;
  };
  render();

  lockoutTimer = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearLockoutTimer();
      loginLockout.hidden = true;
      loginButton.disabled = false;
      return;
    }
    render();
  }, 1000);
}

async function loadAuthInfo() {
  try {
    const response = await fetch('/api/auth-info', { cache: 'no-store' });
    if (!response.ok) return;
    const info = await response.json();
    if (info.antiBruteForce && securityPolicyNote) {
      const span = securityPolicyNote.querySelector('span');
      if (span) {
        span.textContent = `Proteksi anti brute force aktif: maksimal ${info.antiBruteForce.maxAccountFailures} percobaan gagal per ${info.antiBruteForce.windowMinutes} menit sebelum dikunci sementara.`;
      }
    }
    if (info.localDemoMode && loginFootnote) {
      loginFootnote.textContent = 'Mode penyimpanan lokal aktif (tanpa MySQL). Akun demo tersedia: admin & user (lihat README.md).';
    }
  } catch (error) {
    // Non-critical info fetch
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.hidden = true;
  loginLockout.hidden = true;
  loginButton.disabled = true;

  const formData = new FormData(loginForm);
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        nama: formData.get('nama'),
        password: formData.get('password'),
        next: urlParams.get('next') || ''
      })
    });
    const result = await response.json().catch(() => ({}));

    if (response.status === 429 && result.locked) {
      startLockoutCountdown(
        result.retryAfterSeconds,
        'Login dikunci sementara oleh proteksi anti brute force.'
      );
      return;
    }

    if (!response.ok) {
      throw new Error(result.error || 'Login tidak berhasil.');
    }

    window.location.assign(result.redirectTo || '/dashboard');
  } catch (error) {
    loginError.textContent = error.message || 'Tidak dapat terhubung ke server.';
    loginError.hidden = false;
    loginButton.disabled = false;
  }
});

loadAuthInfo();
