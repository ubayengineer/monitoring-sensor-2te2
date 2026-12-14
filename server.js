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

// ===== Khusus owner: pengaturan akun & lokasi alat =====
const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,30}$/;

// Buat tabel lokasi alat bila belum ada (dipanggil saat start dan otomatis lagi bila tabel hilang)
const CREATE_LOKASI_SQL = `CREATE TABLE IF NOT EXISTS lokasi_perangkat (
    wilayah VARCHAR(50) NOT NULL PRIMARY KEY,
    nama_lokasi VARCHAR(120) NULL,
    alamat VARCHAR(255) NULL,
    latitude DECIMAL(9,6) NULL,
    longitude DECIMAL(9,6) NULL,
    diubah_oleh VARCHAR(100) NULL,
    diubah_pada TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) DEFAULT CHARSET = utf8mb4`;

function ensureLokasiTable(callback) {
  db.query(CREATE_LOKASI_SQL, (error) => {
    if (error) console.error('Gagal menyiapkan tabel lokasi_perangkat:', error.code, error.message);
    if (callback) callback(error);
  });
}
ensureLokasiTable();

// Role dicek ulang ke database agar owner yang sudah diturunkan/dinonaktifkan langsung kehilangan akses
function requireOwner(req, res, next) {
  const deny = () => {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'Fitur ini hanya untuk owner.' });
    }
    return res.redirect('/dashboard');
  };

  if (req.authenticatedRole !== 'owner') return deny();

  db.query(
    'SELECT role, status FROM users WHERE username = ? OR nama = ? LIMIT 1',
    [req.authenticatedUser, req.authenticatedUser],
    (error, rows) => {
      if (error) return reportDatabaseError(res, 'Hak akses belum dapat diperiksa.', error);
      const user = rows && rows[0];
      if (!user || user.role !== 'owner' || (user.status && user.status !== 'Acc')) return deny();
      return next();
    }
  );
}

app.get('/setting', requireAuthentication, requireOwner, (req, res) => {
  res.sendFile(path.join(__dirname, 'private', 'setting.html'));
});

app.get('/api/akun', requireAuthentication, requireOwner, (req, res) => {
  db.query(
    "SELECT nama, username, role, status FROM users ORDER BY (role = 'owner') DESC, nama ASC",
    (error, rows) => {
      if (error) return reportDatabaseError(res, 'Daftar akun belum dapat dimuat.', error);
      return res.json(rows);
    }
  );
});

app.post('/api/akun', requireAuthentication, requireOwner, (req, res) => {
  const body = req.body || {};
  const nama = typeof body.nama === 'string' ? body.nama.trim() : '';
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const role = body.role === 'owner' ? 'owner' : 'pengguna';

  if (nama.length < 2 || nama.length > 60) {
    return res.status(400).json({ error: 'Nama lengkap harus 2–60 karakter.' });
  }
  if (!USERNAME_PATTERN.test(username)) {
    return res.status(400).json({ error: 'Username 3–30 karakter: huruf, angka, titik, garis bawah, atau strip.' });
  }
  if (password.length < 8 || Buffer.byteLength(password) > 72) {
    return res.status(400).json({ error: 'Password minimal 8 karakter (maksimal 72 byte).' });
  }

  // Login mencocokkan nama ATAU username, jadi keduanya harus unik terhadap kedua kolom
  db.query(
    'SELECT 1 FROM users WHERE nama IN (?, ?) OR username IN (?, ?) LIMIT 1',
    [nama, username, nama, username],
    async (error, rows) => {
      if (error) return reportDatabaseError(res, 'Akun belum dapat dibuat.', error);
      if (rows && rows.length) {
        return res.status(409).json({ error: 'Nama atau username sudah dipakai akun lain.' });
      }

      try {
        const hash = await bcrypt.hash(password, 10);
        db.query(
          'INSERT INTO users (nama, username, password, role, status) VALUES (?, ?, ?, ?, ?)',
          [nama, username, hash, role, 'Acc'],
          (insertError) => {
            if (insertError) return reportDatabaseError(res, 'Akun belum dapat dibuat.', insertError);
            return res.status(201).json({ ok: true, nama, username, role });
          }
        );
      } catch (hashError) {
        return reportDatabaseError(res, 'Akun belum dapat dibuat.', hashError);
      }
    }
  );
});

app.delete('/api/akun', requireAuthentication, requireOwner, (req, res) => {
  const body = req.body || {};
  const nama = typeof body.nama === 'string' ? body.nama : '';
  const username = typeof body.username === 'string' && body.username !== '' ? body.username : null;

  if (!nama && !username) {
    return res.status(400).json({ error: 'Akun yang akan dihapus tidak valid.' });
  }

  // Cocokkan persis nama + username (NULL-safe) agar tidak salah hapus akun lain
  db.query(
    'SELECT nama, username, role, status FROM users WHERE nama = ? AND username <=> ? LIMIT 2',
    [nama, username],
    (error, rows) => {
      if (error) return reportDatabaseError(res, 'Akun belum dapat dihapus.', error);
      if (!rows || rows.length === 0) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
      if (rows.length > 1) return res.status(409).json({ error: 'Ada lebih dari satu akun dengan data yang sama; hapus manual lewat database.' });

      const target = rows[0];
      // Akun yang sedang dipakai tidak boleh menghapus dirinya sendiri
      if (target.nama === req.authenticatedUser || target.username === req.authenticatedUser) {
        return res.status(400).json({ error: 'Anda tidak bisa menghapus akun yang sedang dipakai.' });
      }

      const removeAccount = () => {
        db.query(
          'DELETE FROM users WHERE nama = ? AND username <=> ? LIMIT 1',
          [target.nama, target.username],
          (deleteError, result) => {
            if (deleteError) return reportDatabaseError(res, 'Akun belum dapat dihapus.', deleteError);
            if (!result || result.affectedRows === 0) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
            return res.json({ ok: true });
          }
        );
      };

      if (target.role !== 'owner') return removeAccount();

      // Pastikan masih ada owner aktif lain setelah akun ini dihapus
      db.query(
        "SELECT COUNT(*) AS total FROM users WHERE role = 'owner' AND (status IS NULL OR status = 'Acc') AND NOT (nama = ? AND username <=> ?)",
        [target.nama, target.username],
        (countError, countRows) => {
          if (countError) return reportDatabaseError(res, 'Akun belum dapat dihapus.', countError);
          if (!countRows || Number(countRows[0].total) < 1) {
            return res.status(400).json({ error: 'Tidak bisa menghapus owner terakhir.' });
          }
          return removeAccount();
        }
      );
    }
  );
});

app.get('/api/lokasi', requireAuthentication, (req, res) => {
  db.query(
    'SELECT wilayah, nama_lokasi, alamat, latitude, longitude, diubah_oleh, diubah_pada FROM lokasi_perangkat',
    (error, rows) => {
      if (error) return reportDatabaseError(res, 'Lokasi alat belum dapat dimuat.', error);
      return res.json(rows.map((row) => ({
        ...row,
        latitude: row.latitude === null ? null : Number(row.latitude),
        longitude: row.longitude === null ? null : Number(row.longitude)
      })));
    }
  );
});

// Sensor dianggap aktif bila ada data masuk dalam rentang ini
const ACTIVE_WINDOW_SECONDS = 60;

// Dipakai peta di halaman beranda (tanpa login). Hanya lokasi + status aktif/tidak, tanpa nilai sensor.
app.get('/api/lokasi-publik', (req, res) => {
  db.query(
    `SELECT wilayah, nama_lokasi, alamat, latitude, longitude
     FROM lokasi_perangkat
     WHERE latitude IS NOT NULL AND longitude IS NOT NULL
     ORDER BY wilayah ASC`,
    (error, locationRows) => {
      if (error) return reportDatabaseError(res, 'Lokasi alat belum dapat dimuat.', error);

      // Umur data dihitung di database (NOW() vs waktu) agar tidak terpengaruh selisih zona waktu browser
      const placeholders = KELOMPOK_LIST.map(() => '?').join(', ');
      db.query(
        `SELECT wilayah, sensor_id, TIMESTAMPDIFF(SECOND, MAX(waktu), NOW()) AS detik_lalu
         FROM data_sensor
         WHERE wilayah IN (${placeholders}) AND sensor_id IS NOT NULL
         GROUP BY wilayah, sensor_id`,
        KELOMPOK_LIST,
        (statusError, statusRows) => {
          if (statusError) console.error('Status alat belum dapat dihitung:', statusError.message);

          const summary = {};
          (statusRows || []).forEach((row) => {
            const item = summary[row.wilayah] || (summary[row.wilayah] = { total: 0, aktif: 0, detikLalu: null });
            const age = Math.max(0, Number(row.detik_lalu) || 0);
            item.total += 1;
            if (age <= ACTIVE_WINDOW_SECONDS) item.aktif += 1;
            if (item.detikLalu === null || age < item.detikLalu) item.detikLalu = age;
          });

          res.set('Cache-Control', 'no-store');
          return res.json(locationRows.map((row) => {
            const info = summary[row.wilayah];
            return {
              wilayah: row.wilayah,
              nama_lokasi: row.nama_lokasi,
              alamat: row.alamat,
              latitude: Number(row.latitude),
              longitude: Number(row.longitude),
              status: statusError ? null : !info ? 'belum_ada_data' : info.aktif > 0 ? 'aktif' : 'tidak_aktif',
              sensor_aktif: info ? info.aktif : 0,
              sensor_total: info ? info.total : 0,
              detik_lalu: info ? info.detikLalu : null
            };
          }));
        }
      );
    }
  );
});

app.put('/api/lokasi/:wilayah', requireAuthentication, requireOwner, (req, res) => {
  const wilayah = req.params.wilayah;
  if (!KELOMPOK_LIST.includes(wilayah)) {
    return res.status(400).json({ error: 'Kelompok wilayah tidak valid.' });
  }

  const body = req.body || {};
  const cleanText = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
  const parseCoordinate = (value, min, max) => {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const number = Number(String(value).replace(',', '.'));
    return Number.isFinite(number) && number >= min && number <= max ? Number(number.toFixed(6)) : NaN;
  };

  const namaLokasi = cleanText(body.nama_lokasi, 120);
  const alamat = cleanText(body.alamat, 255);
  const latitude = parseCoordinate(body.latitude, -90, 90);
  const longitude = parseCoordinate(body.longitude, -180, 180);

  if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
    return res.status(400).json({ error: 'Koordinat tidak valid (latitude −90 s/d 90, longitude −180 s/d 180).' });
  }
  if ((latitude === null) !== (longitude === null)) {
    return res.status(400).json({ error: 'Latitude dan longitude harus diisi bersamaan.' });
  }

  const saveSql = `INSERT INTO lokasi_perangkat (wilayah, nama_lokasi, alamat, latitude, longitude, diubah_oleh)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nama_lokasi = VALUES(nama_lokasi),
       alamat = VALUES(alamat),
       latitude = VALUES(latitude),
       longitude = VALUES(longitude),
       diubah_oleh = VALUES(diubah_oleh)`;
  const saveParams = [wilayah, namaLokasi, alamat, latitude, longitude, req.authenticatedUser];

  const fail = (error) => {
    // Endpoint ini khusus owner, jadi kode error MySQL ikut ditampilkan untuk memudahkan pelacakan
    const code = error && (error.code || error.errno) ? ` (${error.code || error.errno})` : '';
    return reportDatabaseError(res, `Lokasi alat belum dapat disimpan${code}.`, error);
  };
  const done = () => res.json({ ok: true, wilayah, nama_lokasi: namaLokasi, alamat, latitude, longitude });

  db.query(saveSql, saveParams, (error) => {
    if (!error) return done();
    if (error.code !== 'ER_NO_SUCH_TABLE') return fail(error);

    // Tabel belum ada (pembuatan saat start gagal): buat sekarang lalu coba simpan sekali lagi
    return ensureLokasiTable((createError) => {
      if (createError) return fail(createError);
      return db.query(saveSql, saveParams, (retryError) => (retryError ? fail(retryError) : done()));
    });
  });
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

// Hapus riwayat sensor terpilih (khusus owner)
app.delete('/api/history', requireAuthentication, requireOwner, (req, res) => {
  const rawIds = req.body && Array.isArray(req.body.ids) ? req.body.ids : null;
  if (!rawIds || rawIds.length === 0) {
    return res.status(400).json({ error: 'Pilih minimal satu rekaman untuk dihapus.' });
  }
  if (rawIds.length > 500) {
    return res.status(400).json({ error: 'Maksimal 500 rekaman sekali hapus.' });
  }

  const ids = Array.from(new Set(rawIds.map(Number)));
  if (!ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    return res.status(400).json({ error: 'Data yang dipilih tidak valid.' });
  }

  const placeholders = ids.map(() => '?').join(', ');
  db.query(`DELETE FROM data_sensor WHERE id IN (${placeholders})`, ids, (error, result) => {
    if (error) return reportDatabaseError(res, 'Riwayat sensor belum dapat dihapus.', error);
    return res.json({ ok: true, deleted: result ? result.affectedRows : 0 });
  });
});

function csvCell(value) {
  return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
}

// ===== Unduh riwayat (Excel) =====
// Batas status sama dengan yang dipakai dashboard
const STATUS_RULES = {
  suhu: { safeMax: 32, warningMax: 35 },
  kelembapan: { informational: true },
  asap: { safeMax: 100, warningMax: 300 },
  udara: { safeMax: 55, warningMax: 150 }
};
const STATUS_PRIORITY = { neutral: -1, safe: 0, warning: 1, danger: 2 };
const STATUS_LABEL = { safe: 'Aman', warning: 'Waspada', danger: 'Bahaya', neutral: 'Data tidak lengkap' };
const STATUS_STYLE = {
  safe: { fill: 'FFDCF3EA', font: 'FF15664F' },
  warning: { fill: 'FFFCEFCF', font: 'FF7A4F00' },
  danger: { fill: 'FFFDECEB', font: 'FFA3322B' },
  neutral: { fill: 'FFE8EEF1', font: 'FF54707F' }
};
const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;

function toNumberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function classifyReading(metric, rawValue) {
  const value = toNumberOrNull(rawValue);
  if (value === null) return 'neutral';
  const rule = STATUS_RULES[metric];
  if (rule.informational) return 'safe';
  if (value <= rule.safeMax) return 'safe';
  if (value <= rule.warningMax) return 'warning';
  return 'danger';
}

function overallStatus(row) {
  const known = ['suhu', 'kelembapan', 'asap', 'udara']
    .map((metric) => classifyReading(metric, row[metric]))
    .filter((status) => status !== 'neutral');
  if (!known.length) return 'neutral';
  return known.reduce((worst, status) => (STATUS_PRIORITY[status] > STATUS_PRIORITY[worst] ? status : worst), 'safe');
}

// Nilai waktu digeser +8 jam agar Excel menampilkan jam WITA (Balikpapan) apa adanya
function toWitaCellDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Date(date.getTime() + WITA_OFFSET_MS);
}

function average(values) {
  const valid = values.filter((value) => value !== null);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

async function buildHistoryWorkbook(rows, selectedGroups) {
  const ExcelJS = require('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Sensor 2TE2';
  workbook.created = new Date();

  const scopeLabel = selectedGroups.length === KELOMPOK_LIST.length ? 'Semua Kelompok' : selectedGroups.join(', ');
  const thinBorder = { style: 'thin', color: { argb: 'FFD9E4EA' } };
  const cellBorder = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };
  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2A3D' } };

  const styleHeaderRow = (row) => {
    row.height = 30;
    row.eachCell((cell) => {
      cell.font = { name: 'Calibri', bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
      cell.fill = headerFill;
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = cellBorder;
    });
  };

  // ---------- Sheet 1: Riwayat ----------
  const sheet = workbook.addWorksheet('Riwayat', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  sheet.columns = [
    { key: 'no', width: 6 },
    { key: 'waktu', width: 21 },
    { key: 'wilayah', width: 22 },
    { key: 'sensor', width: 11 },
    { key: 'suhu', width: 12 },
    { key: 'kelembapan', width: 17 },
    { key: 'asap', width: 12 },
    { key: 'udara', width: 16 },
    { key: 'status', width: 19 }
  ];

  sheet.mergeCells('A1:I1');
  sheet.getCell('A1').value = 'Riwayat Data Sensor';
  sheet.getCell('A1').font = { name: 'Calibri', bold: true, size: 16, color: { argb: 'FF0F2A3D' } };
  sheet.getRow(1).height = 26;

  sheet.mergeCells('A2:I2');
  const printedAt = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
  }).format(new Date());
  sheet.getCell('A2').value = `${scopeLabel}  ·  ${rows.length.toLocaleString('id-ID')} rekaman  ·  Diunduh ${printedAt} WITA`;
  sheet.getCell('A2').font = { name: 'Calibri', size: 10.5, color: { argb: 'FF5F7684' } };

  const headerRow = sheet.getRow(4);
  headerRow.values = ['No', 'Waktu (WITA)', 'Kelompok', 'Sensor', 'Suhu (°C)', 'Kelembapan (%)', 'Asap (raw)', 'Kualitas Udara (µg/m³)', 'Status'];
  styleHeaderRow(headerRow);

  rows.forEach((row, index) => {
    const status = overallStatus(row);
    const excelRow = sheet.addRow([
      index + 1,
      toWitaCellDate(row.waktu),
      row.wilayah || '',
      row.sensor_id || '',
      toNumberOrNull(row.suhu),
      toNumberOrNull(row.kelembapan),
      toNumberOrNull(row.asap),
      toNumberOrNull(row.udara),
      STATUS_LABEL[status]
    ]);
    excelRow.height = 19;
    excelRow.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF2C4452' } };
      cell.border = cellBorder;
      cell.alignment = { vertical: 'middle', horizontal: col === 3 ? 'left' : 'center', indent: col === 3 ? 1 : 0 };
      if (index % 2 === 1 && col < 9) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6FAFB' } };
    });
    excelRow.getCell(2).numFmt = 'dd/mm/yyyy hh:mm:ss';
    excelRow.getCell(5).numFmt = '0.0';
    excelRow.getCell(6).numFmt = '0.0';
    excelRow.getCell(7).numFmt = '0.0';
    excelRow.getCell(8).numFmt = '0.0';
    const statusCell = excelRow.getCell(9);
    statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_STYLE[status].fill } };
    statusCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: STATUS_STYLE[status].font } };
  });

  if (!rows.length) {
    sheet.mergeCells('A5:I5');
    sheet.getCell('A5').value = 'Belum ada data untuk dipilih kelompok ini.';
    sheet.getCell('A5').alignment = { horizontal: 'center' };
    sheet.getCell('A5').font = { italic: true, color: { argb: 'FF7B8E99' } };
  } else {
    sheet.autoFilter = { from: 'A4', to: `I${4 + rows.length}` };
  }
  sheet.pageSetup = {
    orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }
  };
  sheet.headerFooter.oddFooter = '&LSensor 2TE2&RHalaman &P dari &N';
  sheet.pageSetup.printTitlesRow = '4:4';

  // ---------- Sheet 2: Ringkasan per kelompok ----------
  const summary = workbook.addWorksheet('Ringkasan', { views: [{ showGridLines: false }] });
  summary.columns = [
    { width: 22 }, { width: 12 }, { width: 14 }, { width: 17 }, { width: 14 }, { width: 22 },
    { width: 11 }, { width: 11 }, { width: 11 }, { width: 22 }
  ];
  summary.mergeCells('A1:J1');
  summary.getCell('A1').value = 'Ringkasan per Kelompok';
  summary.getCell('A1').font = { name: 'Calibri', bold: true, size: 16, color: { argb: 'FF0F2A3D' } };
  summary.getRow(1).height = 26;
  summary.mergeCells('A2:J2');
  summary.getCell('A2').value = 'Dihitung dari semua rekaman pada sheet Riwayat';
  summary.getCell('A2').font = { name: 'Calibri', size: 10.5, color: { argb: 'FF5F7684' } };

  const summaryHeader = summary.getRow(4);
  summaryHeader.values = ['Kelompok', 'Rekaman', 'Rata-rata Suhu (°C)', 'Rata-rata Kelembapan (%)', 'Rata-rata Asap (raw)', 'Rata-rata Kualitas Udara (µg/m³)', 'Aman', 'Waspada', 'Bahaya', 'Data Terakhir (WITA)'];
  styleHeaderRow(summaryHeader);
  summaryHeader.height = 44;

  selectedGroups.forEach((group, index) => {
    const groupRows = rows.filter((row) => row.wilayah === group);
    const counts = { safe: 0, warning: 0, danger: 0 };
    groupRows.forEach((row) => { const st = overallStatus(row); if (counts[st] !== undefined) counts[st] += 1; });
    const times = groupRows.map((row) => toWitaCellDate(row.waktu)).filter(Boolean).map((d) => d.getTime());
    const row = summary.addRow([
      group,
      groupRows.length,
      average(groupRows.map((r) => toNumberOrNull(r.suhu))),
      average(groupRows.map((r) => toNumberOrNull(r.kelembapan))),
      average(groupRows.map((r) => toNumberOrNull(r.asap))),
      average(groupRows.map((r) => toNumberOrNull(r.udara))),
      counts.safe, counts.warning, counts.danger,
      times.length ? new Date(Math.max(...times)) : '—'
    ]);
    row.height = 20;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF2C4452' } };
      cell.border = cellBorder;
      cell.alignment = { vertical: 'middle', horizontal: col === 1 ? 'left' : 'center', indent: col === 1 ? 1 : 0 };
      if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6FAFB' } };
    });
    [3, 4, 5, 6].forEach((col) => { row.getCell(col).numFmt = '0.0'; });
    row.getCell(10).numFmt = 'dd/mm/yyyy hh:mm:ss';
    row.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F2A3D' } };
    [[7, 'safe'], [8, 'warning'], [9, 'danger']].forEach(([col, status]) => {
      row.getCell(col).font = { name: 'Calibri', size: 11, bold: true, color: { argb: STATUS_STYLE[status].font } };
      row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_STYLE[status].fill } };
    });
  });
  summary.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  return workbook;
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

  db.query(sql, selectedGroups, async (error, rows) => {
    if (error) return reportDatabaseError(res, 'Laporan belum dapat dibuat.', error);

    const baseName = selectedGroups.length === 1
      ? `${selectedGroups[0].toLowerCase().replace(/[^a-z0-9]+/g, '-')}-sensor`
      : 'semua-kelompok-sensor';

    // Cadangan format CSV: /api/download?format=csv
    if (req.query.format === 'csv') {
      const columns = ['ID', 'Kelompok Wilayah', 'Sensor', 'Suhu', 'Kelembapan', 'Asap', 'Kualitas Udara', 'Waktu'];
      const lines = [columns.map(csvCell).join(',')];
      rows.forEach((row) => {
        lines.push([row.id, row.wilayah, row.sensor_id, row.suhu, row.kelembapan, row.asap, row.udara, row.waktu]
          .map(csvCell).join(','));
      });
      res.header('Content-Type', 'text/csv; charset=utf-8');
      res.attachment(`${baseName}.csv`);
      return res.send(`﻿${lines.join('\r\n')}`);
    }

    try {
      const workbook = await buildHistoryWorkbook(rows, selectedGroups);
      const buffer = await workbook.xlsx.writeBuffer();
      res.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.attachment(`${baseName}.xlsx`);
      return res.send(Buffer.from(buffer));
    } catch (buildError) {
      return reportDatabaseError(res, 'File Excel belum dapat dibuat.', buildError);
    }
  });
});

// ===== Pembersihan otomatis riwayat sensor =====
// Hanya N rekaman terbaru PER KELOMPOK yang disimpan (default 75 = 3 halaman tabel x 25 baris).
// Rekaman terbaru tiap sensor selalu dipertahankan agar status Aktif/Tidak aktif tetap benar.
// Atur lewat environment variable: HISTORY_KEEP_ROWS (0 = matikan pembersihan), HISTORY_CLEANUP_SECONDS.
const HISTORY_KEEP_ROWS = Number.isFinite(Number(process.env.HISTORY_KEEP_ROWS)) && process.env.HISTORY_KEEP_ROWS !== ''
  ? Math.max(0, Math.floor(Number(process.env.HISTORY_KEEP_ROWS)))
  : 75;
const HISTORY_CLEANUP_SECONDS = Math.max(10, Number(process.env.HISTORY_CLEANUP_SECONDS) || 60);
let cleanupRunning = false;

function cleanupOldHistory() {
  if (!HISTORY_KEEP_ROWS || cleanupRunning) return;
  cleanupRunning = true;

  const sql = `
    DELETE FROM data_sensor
    WHERE id IN (
      SELECT id FROM (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY wilayah ORDER BY id DESC) AS urutan
        FROM data_sensor
      ) AS bertingkat
      WHERE urutan > ?
    )
    AND id NOT IN (
      SELECT max_id FROM (
        SELECT MAX(id) AS max_id FROM data_sensor GROUP BY wilayah, sensor_id
      ) AS terbaru
    )
  `;

  db.query(sql, [HISTORY_KEEP_ROWS], (error, result) => {
    cleanupRunning = false;
    if (error) {
      console.error('Pembersihan riwayat gagal:', error.code || '', error.message);
      return;
    }
    if (result && result.affectedRows > 0) {
      console.log(`Pembersihan riwayat: ${result.affectedRows} rekaman lama dihapus (simpan ${HISTORY_KEEP_ROWS} terbaru per kelompok).`);
    }
  });
}

if (HISTORY_KEEP_ROWS) {
  setTimeout(cleanupOldHistory, 5000);
  setInterval(cleanupOldHistory, HISTORY_CLEANUP_SECONDS * 1000).unref();
  console.log(`Pembersihan otomatis aktif: simpan ${HISTORY_KEEP_ROWS} rekaman terbaru per kelompok, dicek tiap ${HISTORY_CLEANUP_SECONDS} detik.`);
}

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});