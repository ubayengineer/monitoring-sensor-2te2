const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');

const { REGIONS, REGION_SET, REGION_METADATA } = require('./lib/regions');
const { createDatabaseStore } = require('./lib/db');
const {
  LoginRateLimiter,
  getClientIp,
  verifyPasswordConstantTime
} = require('./lib/security');
const { startMqttWorker } = require('./mqtt_worker');

function loadEnvFile(envPath = path.join(__dirname, '.env')) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  content.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) return;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  });
}

loadEnvFile();

const SESSION_COOKIE = 'sensorte2_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const VALID_ROLES = new Set(['user', 'admin']);
const VALID_STATUSES = new Set(['active', 'pending', 'suspended']);
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_VERIFY_TIMEOUT_MS = 5000;

function resolveSessionSecret() {
  const configured = process.env.SESSION_SECRET;
  if (configured && configured.length >= 32) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set to a random value of at least 32 characters in production.');
  }
  console.warn('SESSION_SECRET belum diatur (>=32 karakter). Menggunakan secret acak sementara untuk sesi lokal.');
  return crypto.randomBytes(32).toString('hex');
}

function encodeBase64Url(value) {
  return value.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64, 'base64');
}

function sanitizeNextPath(rawNext, role) {
  const defaultTarget = role === 'admin' ? '/dashboard/admin' : '/dashboard/user';
  if (typeof rawNext !== 'string') return defaultTarget;
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith('/dashboard') || trimmed.startsWith('//')) {
    return defaultTarget;
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    const wilayah = parsed.searchParams.get('wilayah');
    const suffix = wilayah && REGION_SET.has(wilayah)
      ? `?wilayah=${encodeURIComponent(wilayah)}`
      : '';
    if (parsed.pathname === '/dashboard/admin' && role === 'admin') {
      return `/dashboard/admin${suffix}`;
    }
    if (parsed.pathname === '/dashboard/user') {
      return `/dashboard/user${suffix}`;
    }
    return `${defaultTarget}${suffix}`;
  } catch (error) {
    return defaultTarget;
  }
}

function csvCell(value) {
  return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
}

async function verifyCloudflareTurnstileToken({ token, secretKey, remoteIp }) {
  const body = new URLSearchParams({ secret: secretKey, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TURNSTILE_VERIFY_TIMEOUT_MS);
  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      body,
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Turnstile Siteverify returned HTTP ${response.status}.`);
    }

    const result = await response.json();
    return result.success === true && result.action === 'login';
  } finally {
    clearTimeout(timeout);
  }
}

function createApp(options = {}) {
  const db = options.db || createDatabaseStore();
  const rateLimiter = options.rateLimiter || new LoginRateLimiter(options.rateLimiterConfig);
  const sessionSecret = options.sessionSecret || resolveSessionSecret();
  const siteKeyValue = options.turnstileSiteKey ?? process.env.CLOUDFLARE_TURNSTILE_SITE_KEY ?? '';
  const secretKeyValue = options.turnstileSecretKey ?? process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY ?? '';
  const turnstileSiteKey = typeof siteKeyValue === 'string' ? siteKeyValue.trim() : '';
  const turnstileSecretKey = typeof secretKeyValue === 'string' ? secretKeyValue.trim() : '';
  const turnstileEnabled = Boolean(turnstileSiteKey && turnstileSecretKey);
  const verifyTurnstileToken = options.verifyTurnstileToken || verifyCloudflareTurnstileToken;

  if (Boolean(turnstileSiteKey) !== Boolean(turnstileSecretKey)) {
    throw new Error('CLOUDFLARE_TURNSTILE_SITE_KEY and CLOUDFLARE_TURNSTILE_SECRET_KEY must both be set.');
  }
  if (process.env.NODE_ENV === 'production' && !turnstileEnabled) {
    throw new Error('Cloudflare Turnstile keys must be set in production.');
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));
  const frontendBuild = path.join(__dirname, 'dist');
  const frontendIndex = path.join(frontendBuild, 'index.html');
  app.use('/assets', express.static(path.join(frontendBuild, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(frontendBuild, { index: false }));
  app.use(express.static(path.join(__dirname, 'public'), { index: false }));

  function sendFrontend(req, res) {
    res.set('Cache-Control', 'no-store');
    return res.sendFile(frontendIndex);
  }

  function createSessionToken(user) {
    const payload = encodeBase64Url(Buffer.from(JSON.stringify({
      username: user.username || user.nama,
      role: user.role,
      expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000
    })));
    const signature = encodeBase64Url(crypto.createHmac('sha256', sessionSecret).update(payload).digest());
    return `${payload}.${signature}`;
  }

  function getSession(req) {
    const cookie = (req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${SESSION_COOKIE}=`));

    if (!cookie) return null;

    const token = cookie.slice(SESSION_COOKIE.length + 1);
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return null;

    const expected = crypto.createHmac('sha256', sessionSecret).update(payload).digest();
    const actual = decodeBase64Url(signature);
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

    try {
      const session = JSON.parse(decodeBase64Url(payload).toString('utf8'));
      if (typeof session.username !== 'string' || session.expiresAt <= Date.now()) return null;
      return session;
    } catch (error) {
      return null;
    }
  }

  function setSessionCookie(res, token) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${token}; Max-Age=${SESSION_TTL_SECONDS}; Path=/; HttpOnly; SameSite=Strict${secure}`
    );
  }

  function clearSessionCookie(res) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict${secure}`
    );
  }

  async function requireAuthentication(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const session = getSession(req);
    if (!session) {
      if (req.path.startsWith('/api/')) {
        return res.status(401).json({ error: 'Silakan login untuk mengakses data dashboard.' });
      }
      const nextTarget = encodeURIComponent(req.originalUrl || '/dashboard');
      return res.redirect(`/login?next=${nextTarget}`);
    }

    try {
      const user = await db.getUserByName(session.username);
      if (!user) {
        clearSessionCookie(res);
        if (req.path.startsWith('/api/')) {
          return res.status(401).json({ error: 'Sesi tidak lagi valid. Silakan login kembali.' });
        }
        return res.redirect('/login');
      }
      if (user.status !== 'active') {
        clearSessionCookie(res);
        const statusMsg = user.status === 'pending'
          ? 'Akun Anda masih menunggu persetujuan administrator.'
          : 'Akun Anda sedang ditangguhkan oleh administrator.';
        if (req.path.startsWith('/api/')) {
          return res.status(403).json({ error: statusMsg });
        }
        return res.redirect(`/login?status=${encodeURIComponent(user.status)}`);
      }

      req.auth = {
        id: user.id,
        nama: user.nama,
        username: user.username || user.nama,
        role: user.role === 'admin' ? 'admin' : 'user',
        status: user.status
      };
      req.authenticatedUser = req.auth.username;
      return next();
    } catch (error) {
      console.error('Gagal memverifikasi sesi:', error);
      return res.status(500).json({ error: 'Gagal memverifikasi sesi pengguna.' });
    }
  }

  function requireAdmin(req, res, next) {
    if (!req.auth || req.auth.role !== 'admin') {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ error: 'Akses ditolak. Fitur ini hanya tersedia untuk Administrator.' });
      }
      return res.redirect('/dashboard/user');
    }
    return next();
  }

  function getRequestedRegion(req, res) {
    const region = req.query.wilayah;
    if (!REGION_SET.has(region)) {
      res.status(400).json({ error: 'Wilayah tidak valid.' });
      return null;
    }
    return region;
  }

  function reportDatabaseError(res, message, error) {
    console.error(message, error);
    return res.status(500).json({ error: message });
  }

  // Public pages & public API
  app.get('/', sendFrontend);

  app.get('/portofolio', (req, res) => {
    sendFrontend(req, res);
  });

  app.get('/api/public/regions', (req, res) => {
    res.json({
      regions: REGIONS,
      metadata: REGION_METADATA
    });
  });

  app.get('/api/auth-info', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      storageMode: db.mode,
      localDemoMode: db.mode === 'local',
      antiBruteForce: {
        maxAccountFailures: rateLimiter.config.maxAccountFailures,
        windowMinutes: Math.round(rateLimiter.config.windowMs / 60000),
        baseLockMinutes: Math.round(rateLimiter.config.baseAccountLockMs / 60000)
      },
      turnstile: {
        enabled: turnstileEnabled,
        siteKey: turnstileEnabled ? turnstileSiteKey : null
      }
    });
  });

  // Login & Logout
  app.get('/login', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const session = getSession(req);
    if (session) {
      try {
        const user = await db.getUserByName(session.username);
        if (user && user.status === 'active') {
          return res.redirect(sanitizeNextPath(req.query.next, user.role));
        }
      } catch (error) {
        // Proceed to login page if session lookup fails
      }
    }
    return sendFrontend(req, res);
  });

  app.post('/api/login', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { nama, password, next: requestedNext, turnstileToken } = req.body || {};
    const trimmedName = typeof nama === 'string' ? nama.trim() : '';

    if (!trimmedName || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Nama pengguna dan password wajib diisi.' });
    }

    const ip = getClientIp(req);
    const rateStatus = rateLimiter.check(ip, trimmedName);
    if (!rateStatus.allowed) {
      res.set('Retry-After', String(rateStatus.retryAfterSeconds));
      const scopeLabel = rateStatus.scope === 'ip'
        ? 'Terlalu banyak percobaan login gagal dari perangkat ini.'
        : 'Terlalu banyak percobaan login gagal untuk akun ini.';
      return res.status(429).json({
        error: `${scopeLabel} Coba lagi dalam ${rateStatus.retryAfterSeconds} detik.`,
        locked: true,
        scope: rateStatus.scope,
        retryAfterSeconds: rateStatus.retryAfterSeconds,
        lockedUntil: rateStatus.lockedUntil
      });
    }

    if (turnstileEnabled) {
      const token = typeof turnstileToken === 'string' ? turnstileToken.trim() : '';
      if (!token || token.length > 2048) {
        return res.status(400).json({ error: 'Selesaikan verifikasi Cloudflare sebelum login.' });
      }

      try {
        const verified = await verifyTurnstileToken({
          token,
          secretKey: turnstileSecretKey,
          remoteIp: ip
        });
        if (verified !== true) {
          return res.status(403).json({ error: 'Verifikasi Cloudflare gagal. Silakan coba kembali.' });
        }
      } catch (error) {
        console.error('Gagal memverifikasi Cloudflare Turnstile:', error);
        return res.status(503).json({ error: 'Layanan verifikasi keamanan sedang tidak tersedia.' });
      }
    }

    try {
      const user = await db.getUserByName(trimmedName);
      const validPassword = await verifyPasswordConstantTime(password, user ? user.password : null);

      if (!user || !validPassword) {
        const failure = rateLimiter.recordFailure(ip, trimmedName);
        await db.insertSecurityLog({
          eventType: failure.locked ? 'BRUTE_FORCE_LOCKED' : 'LOGIN_FAILED',
          username: trimmedName,
          ip,
          detail: failure.locked
            ? `Blokir sementara (${failure.scope}) selama ${failure.retryAfterSeconds} detik akibat percobaan gagal berulang.`
            : `Percobaan login gagal. Sisa percobaan sebelum kunci: ${failure.remainingAttempts}.`
        });

        if (failure.locked) {
          res.set('Retry-After', String(failure.retryAfterSeconds));
          return res.status(429).json({
            error: `Terlalu banyak percobaan login gagal. Akses login dikunci sementara selama ${failure.retryAfterSeconds} detik.`,
            locked: true,
            scope: failure.scope,
            retryAfterSeconds: failure.retryAfterSeconds,
            lockedUntil: failure.lockedUntil
          });
        }

        return res.status(401).json({
          error: `Nama pengguna atau password tidak sesuai. Sisa percobaan: ${failure.remainingAttempts}.`,
          remainingAttempts: failure.remainingAttempts
        });
      }

      if (user.status !== 'active') {
        const statusDetail = user.status === 'pending'
          ? 'Akun Anda masih menunggu persetujuan (Pending) oleh administrator.'
          : 'Akun Anda ditolak atau ditangguhkan. Silakan hubungi administrator untuk peninjauan akun.';
        await db.insertSecurityLog({
          eventType: 'LOGIN_BLOCKED_STATUS',
          username: user.username || user.nama,
          ip,
          detail: `Percobaan login pada akun berstatus ${user.status}.`
        });
        return res.status(403).json({ error: statusDetail });
      }

      const loginIdentifier = user.username || user.nama;
      rateLimiter.recordSuccess(ip, trimmedName);
      if (loginIdentifier.toLowerCase() !== trimmedName.toLowerCase()) {
        rateLimiter.recordSuccess(ip, loginIdentifier);
      }
      await db.touchLastLogin(loginIdentifier);
      await db.insertSecurityLog({
        eventType: 'LOGIN_SUCCESS',
        username: loginIdentifier,
        ip,
        detail: `Login berhasil sebagai ${user.role}.`
      });

      setSessionCookie(res, createSessionToken(user));
      return res.json({
        ok: true,
        role: user.role,
        redirectTo: sanitizeNextPath(requestedNext, user.role)
      });
    } catch (error) {
      return reportDatabaseError(res, 'Login belum dapat diproses.', error);
    }
  });

  app.post('/api/logout', requireAuthentication, (req, res) => {
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  app.get('/api/me', requireAuthentication, (req, res) => {
    return res.json(req.auth);
  });

  // Role-separated dashboards
  app.get('/dashboard', requireAuthentication, (req, res) => {
    const wilayah = typeof req.query.wilayah === 'string' && REGION_SET.has(req.query.wilayah)
      ? `?wilayah=${encodeURIComponent(req.query.wilayah)}`
      : '';
    const target = req.auth.role === 'admin' ? '/dashboard/admin' : '/dashboard/user';
    return res.redirect(`${target}${wilayah}`);
  });

  app.get('/dashboard/user', requireAuthentication, (req, res) => {
    return sendFrontend(req, res);
  });

  app.get('/dashboard/admin', requireAuthentication, requireAdmin, (req, res) => {
    return sendFrontend(req, res);
  });

  // Sensor monitoring endpoints (accessible by both user & admin)
  app.get('/api/sensor', requireAuthentication, async (req, res) => {
    const region = getRequestedRegion(req, res);
    if (!region) return;

    try {
      const results = await db.getLatestSensorsByRegion(region);
      return res.json(results);
    } catch (error) {
      return reportDatabaseError(res, 'Data sensor belum dapat dimuat.', error);
    }
  });

  app.get('/api/history', requireAuthentication, async (req, res) => {
    const region = getRequestedRegion(req, res);
    if (!region) return;

    try {
      const results = await db.getHistoryByRegion(region);
      return res.json(results);
    } catch (error) {
      return reportDatabaseError(res, 'Riwayat sensor belum dapat dimuat.', error);
    }
  });

  app.get('/api/summary', requireAuthentication, async (req, res) => {
    try {
      const summaries = await db.getAllRegionSummaries();
      return res.json({ regions: summaries });
    } catch (error) {
      return reportDatabaseError(res, 'Ringkasan wilayah belum dapat dimuat.', error);
    }
  });

  // Admin-only CSV download (wide access)
  app.get('/api/download', requireAuthentication, requireAdmin, async (req, res) => {
    const requested = req.query.wilayah;
    const exportAll = requested === 'all';
    if (!exportAll && !REGION_SET.has(requested)) {
      return res.status(400).json({ error: 'Wilayah tidak valid.' });
    }

    try {
      const rows = exportAll
        ? await db.getAllHistory()
        : await db.getHistoryByRegion(requested);

      const columns = ['ID', 'Wilayah', 'Sensor', 'Suhu (°C)', 'Kelembapan (%)', 'Gas/Asap (skala 0–500)', 'Debu PM2.5 (µg/m³)', 'Waktu'];
      const lines = [columns.map(csvCell).join(',')];
      rows.forEach((row) => {
        lines.push([
          row.id, row.wilayah, row.sensor_id, row.suhu, row.kelembapan, row.asap, row.udara, row.waktu
        ].map(csvCell).join(','));
      });

      const filename = exportAll
        ? 'semua-wilayah-balikpapan-sensor.csv'
        : `${requested.toLowerCase().replace(/ /g, '-')}-sensor.csv`;
      res.header('Content-Type', 'text/csv; charset=utf-8');
      res.attachment(filename);
      return res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch (error) {
      return reportDatabaseError(res, 'Laporan belum dapat dibuat.', error);
    }
  });

  // Admin-only sensor record maintenance
  app.delete('/api/admin/sensor/:id', requireAuthentication, requireAdmin, async (req, res) => {
    const recordId = Number(req.params.id);
    if (!Number.isInteger(recordId) || recordId <= 0) {
      return res.status(400).json({ error: 'ID rekaman sensor tidak valid.' });
    }

    try {
      const deleted = await db.deleteSensorReading(recordId);
      if (!deleted) {
        return res.status(404).json({ error: 'Rekaman sensor tidak ditemukan.' });
      }
      await db.insertSecurityLog({
        eventType: 'SENSOR_RECORD_DELETED',
        username: req.auth.nama,
        ip: getClientIp(req),
        detail: `Admin menghapus rekaman sensor ID #${recordId}.`
      });
      return res.json({ ok: true });
    } catch (error) {
      return reportDatabaseError(res, 'Gagal menghapus rekaman sensor.', error);
    }
  });

  // Admin-only Account Review & Management
  app.get('/api/admin/users', requireAuthentication, requireAdmin, async (req, res) => {
    try {
      const users = await db.listUsers();
      const enriched = users.map((user) => ({
        ...user,
        isLocked: rateLimiter.isAccountLocked(user.username || user.nama)
      }));
      return res.json({ users: enriched });
    } catch (error) {
      return reportDatabaseError(res, 'Daftar akun belum dapat dimuat.', error);
    }
  });

  app.post('/api/admin/users', requireAuthentication, requireAdmin, async (req, res) => {
    const { nama, username, password, role = 'user', status = 'active' } = req.body || {};
    const loginName = typeof username === 'string' && username.trim()
      ? username.trim()
      : (typeof nama === 'string' ? nama.trim() : '');
    const displayName = typeof nama === 'string' && nama.trim() ? nama.trim() : loginName;

    if (!loginName || loginName.length < 3 || loginName.length > 50 || !/^[a-zA-Z0-9_.-]+$/.test(loginName)) {
      return res.status(400).json({
        error: 'Username harus 3–50 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).'
      });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter.' });
    }
    if (!VALID_ROLES.has(role) || !VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Peran atau status akun tidak valid.' });
    }

    try {
      const passwordHash = await bcrypt.hash(password, 10);
      const created = await db.createUser({
        nama: displayName,
        username: loginName,
        passwordHash,
        role,
        status
      });
      await db.insertSecurityLog({
        eventType: 'ACCOUNT_CREATED',
        username: req.auth.username,
        ip: getClientIp(req),
        detail: `Admin membuat akun "${created.username || created.nama}" (peran: ${created.role}, status: ${created.status}).`
      });
      return res.status(201).json({ user: { ...created, isLocked: false } });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Username sudah digunakan.' });
      }
      return reportDatabaseError(res, 'Gagal membuat akun baru.', error);
    }
  });

  app.patch('/api/admin/users/:nama', requireAuthentication, requireAdmin, async (req, res) => {
    const targetName = String(req.params.nama || '').trim();
    const { role, status, password } = req.body || {};

    if (!targetName) {
      return res.status(400).json({ error: 'Username wajib ditentukan.' });
    }
    if (role !== undefined && !VALID_ROLES.has(role)) {
      return res.status(400).json({ error: 'Peran tidak valid.' });
    }
    if (status !== undefined && !VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Status akun tidak valid.' });
    }
    if (password !== undefined && (typeof password !== 'string' || password.length < 6)) {
      return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    }

    const isSelf = targetName.toLowerCase() === req.auth.username.toLowerCase();
    if (isSelf && (role === 'user' || (status !== undefined && status !== 'active'))) {
      return res.status(400).json({
        error: 'Anda tidak dapat menurunkan peran atau menonaktifkan akun Anda sendiri.'
      });
    }

    try {
      const existing = await db.getUserByName(targetName);
      if (!existing) {
        return res.status(404).json({ error: 'Akun tidak ditemukan.' });
      }

      const key = existing.username || existing.nama;
      const updates = {};
      if (role !== undefined) updates.role = role;
      if (status !== undefined) updates.status = status;
      if (password !== undefined) updates.passwordHash = await bcrypt.hash(password, 10);

      const updated = await db.updateUser(key, updates);
      await db.insertSecurityLog({
        eventType: 'ACCOUNT_UPDATED',
        username: req.auth.username,
        ip: getClientIp(req),
        detail: `Admin memperbarui akun "${key}" (${Object.keys(updates).join(', ')}).`
      });
      return res.json({
        user: {
          ...updated,
          isLocked: rateLimiter.isAccountLocked(updated.username || updated.nama)
        }
      });
    } catch (error) {
      return reportDatabaseError(res, 'Gagal memperbarui akun.', error);
    }
  });

  app.delete('/api/admin/users/:nama', requireAuthentication, requireAdmin, async (req, res) => {
    const targetName = String(req.params.nama || '').trim();
    if (!targetName) {
      return res.status(400).json({ error: 'Username tidak valid.' });
    }
    if (targetName.toLowerCase() === req.auth.username.toLowerCase()) {
      return res.status(400).json({ error: 'Anda tidak dapat menghapus akun Anda sendiri.' });
    }

    try {
      const existing = await db.getUserByName(targetName);
      if (!existing) {
        return res.status(404).json({ error: 'Akun tidak ditemukan.' });
      }
      const key = existing.username || existing.nama;
      await db.deleteUser(key);
      rateLimiter.unlockAccount(key);
      await db.insertSecurityLog({
        eventType: 'ACCOUNT_DELETED',
        username: req.auth.username,
        ip: getClientIp(req),
        detail: `Admin menghapus akun "${key}".`
      });
      return res.json({ ok: true });
    } catch (error) {
      return reportDatabaseError(res, 'Gagal menghapus akun.', error);
    }
  });

  app.post('/api/admin/users/:nama/unlock', requireAuthentication, requireAdmin, async (req, res) => {
    const targetName = String(req.params.nama || '').trim();
    if (!targetName) {
      return res.status(400).json({ error: 'Nama pengguna tidak valid.' });
    }

    const cleared = rateLimiter.unlockAccount(targetName);
    await db.insertSecurityLog({
      eventType: 'ACCOUNT_UNLOCKED',
      username: req.auth.nama,
      ip: getClientIp(req),
      detail: `Admin membuka kunci anti-brute-force untuk "${targetName}" (${cleared} entri).`
    });
    return res.json({ ok: true, cleared });
  });

  // Admin-only Security & Anti-Brute-Force Overview
  app.get('/api/admin/security', requireAuthentication, requireAdmin, async (req, res) => {
    try {
      const locks = rateLimiter.getActiveLocks();
      const logs = await db.getSecurityLogs(60);
      return res.json({ locks, logs });
    } catch (error) {
      return reportDatabaseError(res, 'Log keamanan belum dapat dimuat.', error);
    }
  });

  app.post('/api/admin/security/unlock', requireAuthentication, requireAdmin, async (req, res) => {
    const { key, username } = req.body || {};
    let unlocked = false;
    if (typeof key === 'string' && key) {
      unlocked = rateLimiter.unlockByKey(key);
    } else if (typeof username === 'string' && username.trim()) {
      unlocked = rateLimiter.unlockAccount(username.trim()) > 0;
    } else {
      return res.status(400).json({ error: 'Kunci atau nama pengguna harus disertakan.' });
    }

    await db.insertSecurityLog({
      eventType: 'LOCK_CLEARED',
      username: req.auth.nama,
      ip: getClientIp(req),
      detail: `Admin menghapus blokir login (${key || username}).`
    });
    return res.json({ ok: true, unlocked });
  });

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return sendFrontend(req, res);
  });

  return { app, db, rateLimiter };
}

async function startServer() {
  const PORT = process.env.PORT || 8080;
  const { app, db } = createApp();
  await db.init();
  startMqttWorker(db);

  return app.listen(PORT, () => {
    console.log(`Server SensorTE2 berjalan di http://localhost:${PORT} (mode penyimpanan: ${db.mode})`);
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Gagal memulai server:', error);
    process.exit(1);
  });
}

module.exports = {
  createApp,
  startServer
};
