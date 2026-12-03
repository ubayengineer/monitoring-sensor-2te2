const crypto = require('crypto');
const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('./mqtt_worker');

const app = express();
const PORT = process.env.PORT || 8080;
const SESSION_COOKIE = 'sensorly_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const SESSION_SECRET = process.env.SESSION_SECRET;
const REGIONS = [
  'Balikpapan Utara',
  'Balikpapan Selatan',
  'Balikpapan Kota',
  'Balikpapan Tengah',
  'Balikpapan Barat'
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

function createSessionToken(username) {
  const payload = encodeBase64Url(Buffer.from(JSON.stringify({
    username,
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
  res.set('Cache-Control', 'no-store');
  return next();
}

function getRequestedRegion(req, res) {
  const region = req.query.wilayah;
  if (!REGIONS.includes(region)) {
    res.status(400).json({ error: 'Wilayah tidak valid.' });
    return null;
  }
  return region;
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

  db.query('SELECT nama, password FROM users WHERE nama = ? LIMIT 1', [nama.trim()], async (error, rows) => {
    if (error) return reportDatabaseError(res, 'Login belum dapat diproses.', error);

    try {
      const user = rows[0];
      const validPassword = user && typeof user.password === 'string'
        ? await bcrypt.compare(password, user.password)
        : false;
      if (!validPassword) return res.status(401).json({ error: 'Nama pengguna atau password tidak sesuai.' });

      setSessionCookie(res, createSessionToken(user.nama));
      return res.json({ ok: true });
    } catch (compareError) {
      return reportDatabaseError(res, 'Login belum dapat diproses.', compareError);
    }
  });
});

app.post('/api/logout', requireAuthentication, (req, res) => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict${secure}`
  );
  return res.json({ ok: true });
});

app.get('/dashboard', requireAuthentication, (req, res) => {
  res.sendFile(path.join(__dirname, 'private', 'dashboard.html'));
});

app.get('/api/sensor', requireAuthentication, (req, res) => {
  const region = getRequestedRegion(req, res);
  if (!region) return;

  const sql = `
    SELECT latest.id, latest.sensor_id, latest.wilayah, latest.suhu, latest.asap, latest.udara, latest.waktu
    FROM data_sensor AS latest
    INNER JOIN (
      SELECT sensor_id, MAX(id) AS max_id
      FROM data_sensor
      WHERE wilayah = ?
      GROUP BY sensor_id
    ) AS newest ON latest.id = newest.max_id
    ORDER BY latest.sensor_id ASC
  `;

  db.query(sql, [region], (error, results) => {
    if (error) return reportDatabaseError(res, 'Data sensor belum dapat dimuat.', error);
    return res.json(results);
  });
});

app.get('/api/history', requireAuthentication, (req, res) => {
  const region = getRequestedRegion(req, res);
  if (!region) return;

  const sql = `
    SELECT id, sensor_id, wilayah, suhu, asap, udara, waktu
    FROM data_sensor
    WHERE wilayah = ?
    ORDER BY waktu DESC, id DESC
  `;

  db.query(sql, [region], (error, results) => {
    if (error) return reportDatabaseError(res, 'Riwayat sensor belum dapat dimuat.', error);
    return res.json(results);
  });
});

function csvCell(value) {
  return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
}

app.get('/api/download', requireAuthentication, (req, res) => {
  const region = getRequestedRegion(req, res);
  if (!region) return;

  const sql = `
    SELECT id, wilayah, sensor_id, suhu, asap, udara, waktu
    FROM data_sensor
    WHERE wilayah = ?
    ORDER BY waktu DESC, id DESC
  `;

  db.query(sql, [region], (error, rows) => {
    if (error) return reportDatabaseError(res, 'Laporan belum dapat dibuat.', error);

    const columns = ['ID', 'Wilayah', 'Sensor', 'Suhu', 'Asap', 'Udara', 'Waktu'];
    const lines = [columns.map(csvCell).join(',')];
    rows.forEach((row) => {
      lines.push([
        row.id, row.wilayah, row.sensor_id, row.suhu, row.asap, row.udara, row.waktu
      ].map(csvCell).join(','));
    });

    const filename = region.toLowerCase().replace(/ /g, '-') + '-sensor.csv';
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.attachment(filename);
    return res.send(`\uFEFF${lines.join('\r\n')}`);
  });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});
