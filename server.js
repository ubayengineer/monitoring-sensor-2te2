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

function formatSqlDateTime(dateObj) {
  const pad = (num) => String(num).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())} ` +
    `${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:${pad(dateObj.getSeconds())}`;
}

function queryAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (error, results) => {
      if (error) return reject(error);
      return resolve(results);
    });
  });
}

async function seedInitialData() {
  try {
    await queryAsync(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nama VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        role ENUM('owner', 'pengguna') NOT NULL DEFAULT 'pengguna'
      )
    `).catch(() => {});

    await queryAsync(`
      ALTER TABLE users ADD COLUMN role ENUM('owner', 'pengguna') NOT NULL DEFAULT 'pengguna'
    `).catch(() => {});

    await queryAsync(`
      CREATE TABLE IF NOT EXISTS data_sensor (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sensor_id VARCHAR(50) NOT NULL,
        wilayah VARCHAR(100) NOT NULL,
        suhu DECIMAL(5,2) NOT NULL,
        kelembapan DECIMAL(5,2) NOT NULL DEFAULT 65.00,
        asap DECIMAL(7,2) NOT NULL,
        udara DECIMAL(7,2) NOT NULL DEFAULT 80.00,
        waktu DATETIME NOT NULL
      )
    `).catch(() => {});

    await queryAsync(`
      ALTER TABLE data_sensor ADD COLUMN kelembapan DECIMAL(5,2) NOT NULL DEFAULT 65.00
    `).catch(() => {});

    const userCountRows = await queryAsync('SELECT COUNT(*) AS total FROM users');
    const totalUsers = Number((userCountRows && userCountRows[0] && userCountRows[0].total) || 0);
    if (totalUsers === 0) {
      const ownerHash = await bcrypt.hash('owner123', 10);
      const userHash = await bcrypt.hash('pengguna123', 10);
      await queryAsync(
        'INSERT INTO users (nama, password, role) VALUES (?, ?, ?), (?, ?, ?)',
        ['owner', ownerHash, 'owner', 'pengguna', userHash, 'pengguna']
      );
      console.log('Seed akun berhasil: owner / owner123 (role: owner) & pengguna / pengguna123 (role: pengguna)');
    }

    const sensorCountRows = await queryAsync('SELECT COUNT(*) AS total FROM data_sensor');
    const totalSensor = Number((sensorCountRows && sensorCountRows[0] && sensorCountRows[0].total) || 0);
    if (totalSensor === 0) {
      const now = Date.now();
      const rowsToInsert = [];

      KELOMPOK_LIST.forEach((kelompok, kIndex) => {
        const sensorCode = `SNS-${String(kIndex + 1).padStart(2, '0')}`;
        for (let step = 11; step >= 0; step -= 1) {
          const timestamp = formatSqlDateTime(new Date(now - step * 10 * 60 * 1000));
          const suhu = Number((26.5 + kIndex * 0.7 + Math.sin(step * 0.7 + kIndex) * 2.1 + (Math.random() * 1.4 - 0.7)).toFixed(1));
          const kelembapan = Number((60 + ((kIndex * 4 + step * 2) % 24) + (Math.random() * 4 - 2)).toFixed(1));
          const asap = Number((28 + kIndex * 9 + Math.cos(step * 0.6 + kIndex) * 14 + (Math.random() * 12)).toFixed(1));
          const udara = Number((55 + kIndex * 11 + Math.sin(step * 0.5 + kIndex) * 18 + (Math.random() * 14)).toFixed(1));

          rowsToInsert.push([sensorCode, kelompok, suhu, kelembapan, asap, udara, timestamp]);
        }
      });

      const placeholders = rowsToInsert.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
      const flatParams = rowsToInsert.flat();
      await queryAsync(
        `INSERT INTO data_sensor (sensor_id, wilayah, suhu, kelembapan, asap, udara, waktu) VALUES ${placeholders}`,
        flatParams
      );
      console.log('Seed data dummy sensor untuk 7 kelompok berhasil dimasukkan.');
    }
  } catch (error) {
    console.error('Gagal melakukan seed awal database:', error);
  }
}

app.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/login', (req, res) => {
  if (getSession(req)) return res.redirect('/dashboard');
  res.set('Cache-Control', 'no-store');
  return res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.post('/api/login', async (req, res) => {
  const { nama, password } = req.body || {};
  if (typeof nama !== 'string' || typeof password !== 'string' || !nama.trim() || !password) {
    return res.status(400).json({ error: 'Nama pengguna dan password wajib diisi.' });
  }

  try {
    const rows = await queryAsync(
      'SELECT nama, password, role FROM users WHERE nama = ? LIMIT 1',
      [nama.trim()]
    );
    const user = rows && rows[0];
    const validPassword = user && typeof user.password === 'string'
      ? await bcrypt.compare(password, user.password)
      : false;

    if (!validPassword) {
      return res.status(401).json({ error: 'Nama pengguna atau password tidak sesuai.' });
    }

    const role = user.role === 'owner' ? 'owner' : 'pengguna';
    setSessionCookie(res, createSessionToken(user.nama, role));
    return res.json({ ok: true, nama: user.nama, role });
  } catch (error) {
    return reportDatabaseError(res, 'Login belum dapat diproses.', error);
  }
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

app.post('/api/users', requireAuthentication, async (req, res) => {
  if (req.authenticatedRole !== 'owner') {
    return res.status(403).json({ error: 'Hanya akun dengan role owner yang dapat menambah akun.' });
  }

  const { nama, password, role } = req.body || {};
  if (typeof nama !== 'string' || typeof password !== 'string' || !nama.trim() || password.length < 4) {
    return res.status(400).json({ error: 'Nama pengguna wajib diisi dan password minimal 4 karakter.' });
  }

  const cleanName = nama.trim();
  const targetRole = role === 'owner' ? 'owner' : 'pengguna';

  try {
    const hashed = await bcrypt.hash(password, 10);
    await queryAsync(
      'INSERT INTO users (nama, password, role) VALUES (?, ?, ?)',
      [cleanName, hashed, targetRole]
    );
    return res.status(201).json({ ok: true, nama: cleanName, role: targetRole });
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Nama pengguna sudah terdaftar.' });
    }
    return reportDatabaseError(res, 'Gagal menambahkan akun baru.', error);
  }
});

app.get('/dashboard', requireAuthentication, (req, res) => {
  res.sendFile(path.join(__dirname, 'private', 'dashboard.html'));
});

app.get('/api/sensor', requireAuthentication, async (req, res) => {
  const selectedGroups = getRequestedKelompokList(req, res);
  if (!selectedGroups) return;

  try {
    const placeholders = selectedGroups.map(() => '?').join(', ');
    const sql = `
      SELECT latest.id, latest.sensor_id, latest.wilayah, latest.suhu, latest.kelembapan, latest.asap, latest.udara, latest.waktu
      FROM data_sensor AS latest
      INNER JOIN (
        SELECT wilayah, sensor_id, MAX(id) AS max_id
        FROM data_sensor
        WHERE wilayah IN (${placeholders})
        GROUP BY wilayah, sensor_id
      ) AS newest ON latest.id = newest.max_id
      ORDER BY latest.wilayah ASC, latest.sensor_id ASC
    `;

    const results = await queryAsync(sql, selectedGroups);
    return res.json(results);
  } catch (error) {
    return reportDatabaseError(res, 'Data sensor belum dapat dimuat.', error);
  }
});

app.get('/api/history', requireAuthentication, async (req, res) => {
  const selectedGroups = getRequestedKelompokList(req, res);
  if (!selectedGroups) return;

  try {
    const placeholders = selectedGroups.map(() => '?').join(', ');
    const sql = `
      SELECT id, sensor_id, wilayah, suhu, kelembapan, asap, udara, waktu
      FROM data_sensor
      WHERE wilayah IN (${placeholders})
      ORDER BY waktu DESC, id DESC
      LIMIT 350
    `;

    const results = await queryAsync(sql, selectedGroups);
    return res.json(results);
  } catch (error) {
    return reportDatabaseError(res, 'Riwayat sensor belum dapat dimuat.', error);
  }
});

function csvCell(value) {
  return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
}

app.get('/api/download', requireAuthentication, async (req, res) => {
  const selectedGroups = getRequestedKelompokList(req, res);
  if (!selectedGroups) return;

  try {
    const placeholders = selectedGroups.map(() => '?').join(', ');
    const sql = `
      SELECT id, wilayah, sensor_id, suhu, kelembapan, asap, udara, waktu
      FROM data_sensor
      WHERE wilayah IN (${placeholders})
      ORDER BY waktu DESC, id DESC
    `;

    const rows = await queryAsync(sql, selectedGroups);
    const columns = ['ID', 'Kelompok Wilayah', 'Sensor', 'Suhu', 'Kelembapan', 'Asap', 'Udara', 'Waktu'];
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
  } catch (error) {
    return reportDatabaseError(res, 'Laporan belum dapat dibuat.', error);
  }
});

seedInitialData().finally(() => {
  app.listen(PORT, () => {
    console.log(`Server berjalan di port ${PORT}`);
  });
});