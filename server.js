const crypto = require('crypto');
const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('./mqtt_worker');

const app = express();
const PORT = process.env.PORT || 8080;
const SESSION_COOKIE = 'sensor2te2_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const SESSION_SECRET = process.env.SESSION_SECRET;

const KELOMPOK_LIST = [
  'Balikpapan Utara 1',
  'Balikpapan Utara 2',
  'Balikpapan Selatan',
  'Balikpapan Tengah',
  'Balikpapan Barat',
  'Balikpapan Kota 1',
  'Balikpapan Kota 2'
];

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET must be set to a random value of at least 32 characters.');
}

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function encodeBase64Url(value) {
  return value.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64, 'base64');
}

function createSessionToken(username, role) {
  const payload = encodeBase64Url(Buffer.from(JSON.stringify({
    username,
    role,
    expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000
  })));
  const signature = encodeBase64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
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

  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest();
  const actual = decodeBase64Url(signature);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  try {
    const session = JSON.parse(decodeBase64Url(payload).toString('utf8'));
    if (typeof session.username !== 'string' || session.expiresAt <= Date.now()) return null;
    return {
      username: session.username,
      role: session.role === 'owner' ? 'owner' : 'pengguna',
      expiresAt: session.expiresAt
    };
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

function requireAuthentication(req, res, next) {
  const session = getSession(req);
  if (!session) {
    res.set('Cache-Control', 'no-store');
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({ error: 'Silakan login untuk mengakses data dashboard.' });
    }
    return res.redirect('/login');
  }

  req.authenticatedUser = session.username;
  req.authenticatedRole = session.role;
  res.set('Cache-Control', 'no-store');
  return next();
}

function getRequestedKelompokList(req, res) {
  const rawParam = req.query.kelompok || req.query.wilayah || '';
  const requested = String(rawParam)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const uniqueRequested = Array.from(new Set(requested));
  if (!uniqueRequested.length) {
    return KELOMPOK_LIST;
  }

  const invalid = uniqueRequested.filter((item) => !KELOMPOK_LIST.includes(item));
  if (invalid.length > 0) {
    res.status(400).json({ error: 'Kelompok wilayah tidak valid.' });
    return null;
  }

  return uniqueRequested;
}

function reportDatabaseError(res, message, error) {
  console.error(message, error);
  return res.status(500).json({ error: message });
}

app.get('/login', (req, res) => {
  if (getSession(req)) return res.redirect('/dashboard');
  res.set('Cache-Control', 'no-store');
  return res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.post('/api/login', (req, res) => {
  const { nama, password } = req.body || {};
  if (typeof nama !== 'string' || typeof password !== 'string' || !nama.trim() || !password) {
    return res.status(400).json({ error: 'Nama pengguna dan password wajib diisi.' });
  }

  const inputLogin = nama.trim();
  db.query(
    'SELECT * FROM users WHERE nama = ? OR username = ? LIMIT 1',
    [inputLogin, inputLogin],
    async (error, rows) => {
      if (error) return reportDatabaseError(res, 'Login belum dapat diproses.', error);

      try {
        const user = rows && rows[0];
        if (!user || typeof user.password !== 'string') {
          return res.status(401).json({ error: 'Nama pengguna atau password tidak sesuai.' });
        }

        if (user.status && user.status !== 'Acc') {
          return res.status(403).json({ error: `Status akun masih ${user.status}.` });
        }

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
          return res.status(401).json({ error: 'Nama pengguna atau password tidak sesuai.' });
        }

        const role = user.role === 'owner' ? 'owner' : 'pengguna';
        const displayName = user.username || user.nama;
        setSessionCookie(res, createSessionToken(displayName, role));
        return res.json({ ok: true, nama: displayName, role });
      } catch (compareError) {
        return reportDatabaseError(res, 'Login belum dapat diproses.', compareError);
      }
    }
  );
});

app.post('/api/logout', requireAuthentication, (req, res) => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict${secure}`
  );
  return res.json({ ok: true });
});

app.get('/api/session', requireAuthentication, (req, res) => {
  return res.json({
    ok: true,
    nama: req.authenticatedUser,
    role: req.authenticatedRole
  });
});

app.get('/dashboard', requireAuthentication, (req, res) => {
  res.sendFile(path.join(__dirname, 'private', 'dashboard.html'));
});

app.get('/api/sensor', requireAuthentication, (req, res) => {
  const selectedGroups = getRequestedKelompokList(req, res);
  if (!selectedGroups) return;

  const placeholders = selectedGroups.map(() => '?').join(', ');
  const sql = `
    SELECT latest.*
    FROM data_sensor AS latest
    INNER JOIN (
      SELECT wilayah, sensor_id, MAX(id) AS max_id
      FROM data_sensor
      WHERE wilayah IN (${placeholders})
      GROUP BY wilayah, sensor_id
    ) AS newest ON latest.id = newest.max_id
    ORDER BY latest.wilayah ASC, latest.sensor_id ASC
  `;

  db.query(sql, selectedGroups, (error, results) => {
    if (error) return reportDatabaseError(res, 'Data sensor belum dapat dimuat.', error);
    return res.json(results);
  });
});

app.get('/api/history', requireAuthentication, (req, res) => {
  const selectedGroups = getRequestedKelompokList(req, res);
  if (!selectedGroups) return;

  const placeholders = selectedGroups.map(() => '?').join(', ');
  const sql = `
    SELECT *
    FROM data_sensor
    WHERE wilayah IN (${placeholders})
    ORDER BY waktu DESC, id DESC
    LIMIT 350
  `;

  db.query(sql, selectedGroups, (error, results) => {
    if (error) return reportDatabaseError(res, 'Riwayat sensor belum dapat dimuat.', error);
    return res.json(results);
  });
});

function csvCell(value) {
  return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
}

app.get('/api/download', requireAuthentication, (req, res) => {
  const selectedGroups = getRequestedKelompokList(req, res);
  if (!selectedGroups) return;

  const placeholders = selectedGroups.map(() => '?').join(', ');
  const sql = `
    SELECT *
    FROM data_sensor
    WHERE wilayah IN (${placeholders})
    ORDER BY waktu DESC, id DESC
  `;

  db.query(sql, selectedGroups, (error, rows) => {
    if (error) return reportDatabaseError(res, 'Laporan belum dapat dibuat.', error);

    const columns = ['ID', 'Kelompok Wilayah', 'Sensor', 'Suhu', 'Kelembapan', 'Asap', 'Kualitas Udara', 'Waktu'];
    const lines = [columns.map(csvCell).join(',')];
    rows.forEach((row) => {
      lines.push([
        row.id,
        row.wilayah,
        row.sensor_id,
        row.suhu,
        row.kelembapan,
        row.asap,
        row.udara,
        row.waktu
      ].map(csvCell).join(','));
    });

    const filename = selectedGroups.length === 1
      ? `${selectedGroups[0].toLowerCase().replace(/[^a-z0-9]+/g, '-')}-sensor.csv`
      : 'semua-kelompok-sensor.csv';

    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.attachment(filename);
    return res.send(`\uFEFF${lines.join('\r\n')}`);
  });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});