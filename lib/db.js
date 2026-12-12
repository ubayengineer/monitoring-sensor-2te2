const fs = require('fs');
const path = require('path');
const mysql = require('mysql2');
const bcrypt = require('bcryptjs');
const { REGIONS, REGION_METADATA, getCanonicalRegion } = require('./regions');

const LOCAL_DB_PATH = path.join(__dirname, '..', 'data', 'local_db.json');
const MAX_SECURITY_LOGS = 200;

function isMysqlConfigured() {
  return Boolean(process.env.DB_HOST && process.env.DB_NAME);
}

function normalizeRoleValue(rawRole) {
  const lower = String(rawRole || '').trim().toLowerCase();
  if (lower === 'admin' || lower === 'owner') return 'admin';
  return 'user';
}

function normalizeStatusValue(rawStatus) {
  const lower = String(rawStatus || '').trim().toLowerCase();
  if (lower === 'acc' || lower === 'active') return 'active';
  if (lower === 'pending') return 'pending';
  return 'suspended';
}

function matchesCanonicalRegion(wilayahValue, canonicalRegion) {
  return getCanonicalRegion(wilayahValue) === canonicalRegion;
}

function buildSeedSensors() {
  const now = Date.now();
  const rows = [];
  let nextId = 1;

  REGIONS.forEach((region, regionIndex) => {
    const meta = REGION_METADATA[region];
    const nodes = [`${meta.sensorCodePrefix}-01`, `${meta.sensorCodePrefix}-02`];

    nodes.forEach((sensorId, nodeIndex) => {
      const baseTemp = 27.2 + ((regionIndex + nodeIndex) % 4) * 1.1;
      const baseHumidity = 52 + regionIndex * 2 + nodeIndex * 3;
      const baseSmoke = 65 + regionIndex * 18 + nodeIndex * 35;
      const baseAir = 58 + regionIndex * 22 + nodeIndex * 25;

      for (let step = 11; step >= 0; step -= 1) {
        const offsetMinutes = step * 15 + nodeIndex * 3;
        const wave = Math.sin((step + regionIndex + nodeIndex) * 0.7);
        const suhu = Number((baseTemp + wave * 1.9).toFixed(1));
        const kelembapan = Number((baseHumidity + Math.cos((step + regionIndex + nodeIndex) * 0.5) * 5).toFixed(1));
        const asap = Math.max(20, Math.round(baseSmoke + wave * 28 + (regionIndex === 2 && nodeIndex === 1 && step === 0 ? 150 : 0)));
        const udara = Math.max(20, Math.round(baseAir + wave * 24 + (regionIndex === 4 && nodeIndex === 1 && step === 0 ? 220 : 0)));

        rows.push({
          id: nextId++,
          sensor_id: sensorId,
          wilayah: region,
          suhu,
          kelembapan,
          asap,
          udara,
          waktu: new Date(now - offsetMinutes * 60 * 1000).toISOString()
        });
      }
    });
  });

  return rows;
}

function buildSeedUsers() {
  const now = new Date().toISOString();
  return [
    {
      id: 1,
      nama: 'admin',
      username: 'admin',
      password: bcrypt.hashSync(process.env.DEMO_ADMIN_PASS || 'AdminSensorTE2!23', 10),
      role: 'admin',
      status: 'active',
      created_at: now,
      last_login_at: null
    },
    {
      id: 2,
      nama: 'user',
      username: 'user',
      password: bcrypt.hashSync(process.env.DEMO_USER_PASS || 'UserSensorTE2!23', 10),
      role: 'user',
      status: 'active',
      created_at: now,
      last_login_at: null
    },
    {
      id: 3,
      nama: 'petugas_utara',
      username: 'petugas_utara',
      password: bcrypt.hashSync('PetugasUtara!23', 10),
      role: 'user',
      status: 'pending',
      created_at: now,
      last_login_at: null
    },
    {
      id: 4,
      nama: 'tamu_nonaktif',
      username: 'tamu_nonaktif',
      password: bcrypt.hashSync('TamuNonaktif!23', 10),
      role: 'user',
      status: 'suspended',
      created_at: now,
      last_login_at: null
    }
  ];
}

class LocalJsonStore {
  constructor(filePath = LOCAL_DB_PATH) {
    this.filePath = filePath;
    this.mode = 'local';
    this.data = this._loadOrSeed();
  }

  _loadOrSeed() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.data_sensor)) {
          return {
            users: parsed.users,
            data_sensor: parsed.data_sensor,
            security_logs: Array.isArray(parsed.security_logs) ? parsed.security_logs : []
          };
        }
      }
    } catch (error) {
      console.warn('Gagal membaca local_db.json, membuat data awal baru:', error.message);
    }

    const seeded = {
      users: buildSeedUsers(),
      data_sensor: buildSeedSensors(),
      security_logs: [
        {
          id: 1,
          event_type: 'SYSTEM_INIT',
          username: 'system',
          ip: '127.0.0.1',
          detail: 'Mode penyimpanan lokal aktif dengan data awal 6 kecamatan Balikpapan.',
          created_at: new Date().toISOString()
        }
      ]
    };
    this._save(seeded);
    return seeded;
  }

  _save(data = this.data) {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (error) {
      console.warn('Tidak dapat menulis local_db.json:', error.message);
    }
  }

  async init() {
    return true;
  }

  async getUserByName(loginId) {
    const target = String(loginId || '').trim().toLowerCase();
    const user = this.data.users.find(
      (item) => (item.username && item.username.toLowerCase() === target) || item.nama.toLowerCase() === target
    );
    if (!user) return null;
    return {
      ...user,
      username: user.username || user.nama,
      role: normalizeRoleValue(user.role),
      status: normalizeStatusValue(user.status)
    };
  }

  async listUsers() {
    return this.data.users
      .map((user) => ({
        id: user.id,
        nama: user.nama,
        username: user.username || user.nama,
        role: normalizeRoleValue(user.role),
        status: normalizeStatusValue(user.status),
        created_at: user.created_at || null,
        last_login_at: user.last_login_at || null
      }))
      .sort((a, b) => (a.username || a.nama).localeCompare(b.username || b.nama, 'id'));
  }

  async createUser({ nama, username, passwordHash, role = 'user', status = 'active' }) {
    const loginKey = String(username || nama || '').trim();
    const displayName = String(nama || loginKey).trim();
    const existing = await this.getUserByName(loginKey);
    if (existing) {
      const err = new Error('Nama pengguna sudah terdaftar.');
      err.code = 'ER_DUP_ENTRY';
      throw err;
    }
    const maxId = this.data.users.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const created = {
      id: maxId + 1,
      nama: displayName,
      username: loginKey,
      password: passwordHash,
      role: normalizeRoleValue(role),
      status: normalizeStatusValue(status),
      created_at: new Date().toISOString(),
      last_login_at: null
    };
    this.data.users.push(created);
    this._save();
    return {
      id: created.id,
      nama: created.nama,
      username: created.username,
      role: created.role,
      status: created.status,
      created_at: created.created_at,
      last_login_at: created.last_login_at
    };
  }

  async updateUser(loginId, updates) {
    const target = String(loginId || '').trim().toLowerCase();
    const user = this.data.users.find(
      (item) => (item.username && item.username.toLowerCase() === target) || item.nama.toLowerCase() === target
    );
    if (!user) return null;

    if (updates.role !== undefined) user.role = normalizeRoleValue(updates.role);
    if (updates.status !== undefined) user.status = normalizeStatusValue(updates.status);
    if (updates.passwordHash !== undefined) user.password = updates.passwordHash;
    this._save();

    return {
      id: user.id,
      nama: user.nama,
      username: user.username || user.nama,
      role: user.role,
      status: user.status,
      created_at: user.created_at,
      last_login_at: user.last_login_at
    };
  }

  async deleteUser(loginId) {
    const target = String(loginId || '').trim().toLowerCase();
    const index = this.data.users.findIndex(
      (item) => (item.username && item.username.toLowerCase() === target) || item.nama.toLowerCase() === target
    );
    if (index === -1) return false;
    this.data.users.splice(index, 1);
    this._save();
    return true;
  }

  async touchLastLogin(loginId) {
    const target = String(loginId || '').trim().toLowerCase();
    const user = this.data.users.find(
      (item) => (item.username && item.username.toLowerCase() === target) || item.nama.toLowerCase() === target
    );
    if (user) {
      user.last_login_at = new Date().toISOString();
      this._save();
    }
  }

  async getLatestSensorsByRegion(region) {
    const latestBySensor = new Map();
    for (const row of this.data.data_sensor) {
      if (!matchesCanonicalRegion(row.wilayah, region) || !row.sensor_id) continue;
      const prev = latestBySensor.get(row.sensor_id);
      if (!prev || row.id > prev.id) {
        latestBySensor.set(row.sensor_id, row);
      }
    }
    return Array.from(latestBySensor.values()).sort((a, b) =>
      String(a.sensor_id).localeCompare(String(b.sensor_id))
    );
  }

  async getHistoryByRegion(region) {
    return this.data.data_sensor
      .filter((row) => matchesCanonicalRegion(row.wilayah, region))
      .slice()
      .sort((a, b) => {
        const diff = new Date(b.waktu).getTime() - new Date(a.waktu).getTime();
        return diff !== 0 ? diff : b.id - a.id;
      });
  }

  async getAllHistory() {
    return this.data.data_sensor
      .slice()
      .sort((a, b) => {
        const diff = new Date(b.waktu).getTime() - new Date(a.waktu).getTime();
        return diff !== 0 ? diff : b.id - a.id;
      });
  }

  async getAllRegionSummaries() {
    return Promise.all(
      REGIONS.map(async (region) => {
        const latestSensors = await this.getLatestSensorsByRegion(region);
        const totalRecords = this.data.data_sensor.filter((row) => matchesCanonicalRegion(row.wilayah, region)).length;
        return {
          wilayah: region,
          sensorCount: latestSensors.length,
          totalRecords,
          sensors: latestSensors
        };
      })
    );
  }

  async insertSensorReading({ sensor_id, wilayah, suhu, kelembapan, asap, udara }) {
    const maxId = this.data.data_sensor.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const record = {
      id: maxId + 1,
      sensor_id,
      wilayah,
      suhu,
      kelembapan,
      asap,
      udara,
      waktu: new Date().toISOString()
    };
    this.data.data_sensor.push(record);
    this._save();
    return record;
  }

  async deleteSensorReading(id) {
    const numericId = Number(id);
    const index = this.data.data_sensor.findIndex((row) => row.id === numericId);
    if (index === -1) return false;
    this.data.data_sensor.splice(index, 1);
    this._save();
    return true;
  }

  async insertSecurityLog({ eventType, username = null, ip = null, detail = '' }) {
    const maxId = this.data.security_logs.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    this.data.security_logs.unshift({
      id: maxId + 1,
      event_type: eventType,
      username,
      ip,
      detail,
      created_at: new Date().toISOString()
    });
    if (this.data.security_logs.length > MAX_SECURITY_LOGS) {
      this.data.security_logs.length = MAX_SECURITY_LOGS;
    }
    this._save();
  }

  async getSecurityLogs(limit = 50) {
    return this.data.security_logs.slice(0, limit);
  }
}

class MysqlStore {
  constructor() {
    this.mode = 'mysql';
    this.pool = mysql.createPool({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
      port: process.env.DB_PORT || 3306,
      waitForConnections: true,
      connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 3),
      queueLimit: 0
    });
    this.promisePool = this.pool.promise();
    this.userColumns = new Set(['nama', 'password']);
    this.usesOwnerRoleEnum = false;
    this.usesAccStatusEnum = false;
    this.hasSecurityLogsTable = false;
  }

  async _refreshUserColumns() {
    try {
      const [cols] = await this.promisePool.query('SHOW COLUMNS FROM users');
      this.userColumns = new Set(cols.map((col) => col.Field));

      const roleCol = cols.find((col) => col.Field === 'role');
      this.usesOwnerRoleEnum = Boolean(roleCol && /owner/i.test(roleCol.Type) && /pengguna/i.test(roleCol.Type));

      const statusCol = cols.find((col) => col.Field === 'status');
      this.usesAccStatusEnum = Boolean(statusCol && /acc/i.test(statusCol.Type) && /reject/i.test(statusCol.Type));
    } catch (error) {
      console.warn('Tidak dapat membaca kolom tabel users:', error.message);
    }
  }

  _toDbRole(appRole) {
    const normalized = normalizeRoleValue(appRole);
    if (this.usesOwnerRoleEnum) {
      return normalized === 'admin' ? 'owner' : 'pengguna';
    }
    return normalized;
  }

  _toDbStatus(appStatus) {
    const normalized = normalizeStatusValue(appStatus);
    if (this.usesAccStatusEnum) {
      if (normalized === 'active') return 'Acc';
      if (normalized === 'pending') return 'Pending';
      return 'Reject';
    }
    return normalized;
  }

  async init() {
    try {
      await this.promisePool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id INT AUTO_INCREMENT PRIMARY KEY,
          nama VARCHAR(100) NOT NULL,
          username VARCHAR(50) NOT NULL UNIQUE,
          password VARCHAR(255) NOT NULL,
          role VARCHAR(20) NOT NULL DEFAULT 'user',
          status VARCHAR(20) NOT NULL DEFAULT 'active',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          last_login_at TIMESTAMP NULL DEFAULT NULL
        )
      `);

      await this._refreshUserColumns();
      const missingUserColumns = [
        ['role', "ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'user'"],
        ['status', "ALTER TABLE users ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active'"],
        ['created_at', 'ALTER TABLE users ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP'],
        ['last_login_at', 'ALTER TABLE users ADD COLUMN last_login_at TIMESTAMP NULL DEFAULT NULL']
      ];
      for (const [colName, ddl] of missingUserColumns) {
        if (!this.userColumns.has(colName)) {
          try {
            await this.promisePool.query(ddl);
          } catch (alterError) {
            console.warn(`Gagal menambah kolom ${colName} ke users:`, alterError.message);
          }
        }
      }
      await this._refreshUserColumns();

      await this.promisePool.query(`
        CREATE TABLE IF NOT EXISTS data_sensor (
          id INT AUTO_INCREMENT PRIMARY KEY,
          sensor_id VARCHAR(50) NOT NULL,
          wilayah VARCHAR(100) NOT NULL,
          suhu DECIMAL(5,2) NOT NULL,
          kelembapan DECIMAL(5,2) NULL DEFAULT NULL,
          asap DECIMAL(7,2) NOT NULL,
          udara DECIMAL(7,2) NOT NULL DEFAULT 80.00,
          waktu DATETIME NOT NULL
        )
      `);

      const [sensorColumns] = await this.promisePool.query('SHOW COLUMNS FROM data_sensor');
      if (!sensorColumns.some((column) => column.Field === 'kelembapan')) {
        await this.promisePool.query(
          'ALTER TABLE data_sensor ADD COLUMN kelembapan DECIMAL(5,2) NULL DEFAULT NULL'
        );
      }

      await this.promisePool.query(`
        CREATE TABLE IF NOT EXISTS security_logs (
          id INT AUTO_INCREMENT PRIMARY KEY,
          event_type VARCHAR(50) NOT NULL,
          username VARCHAR(100) NULL,
          ip VARCHAR(64) NULL,
          detail VARCHAR(500) NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      this.hasSecurityLogsTable = true;
    } catch (error) {
      console.warn('Peringatan inisialisasi skema MySQL:', error.message);
    }
  }

  _userSelectColumns() {
    const candidates = ['id', 'nama', 'username', 'password', 'role', 'status', 'created_at', 'last_login_at'];
    return candidates.filter((col) => this.userColumns.has(col)).join(', ');
  }

  _normalizeUserRow(row) {
    if (!row) return null;
    const loginName = row.username || row.nama;
    return {
      id: row.id ?? loginName,
      nama: row.nama || loginName,
      username: loginName,
      password: row.password,
      role: normalizeRoleValue(row.role),
      rawRole: row.role || null,
      status: normalizeStatusValue(row.status),
      rawStatus: row.status || null,
      created_at: row.created_at || null,
      last_login_at: row.last_login_at || null
    };
  }

  async getUserByName(loginId) {
    const cols = this._userSelectColumns() || 'nama, password';
    const trimmed = String(loginId || '').trim();
    const whereClause = this.userColumns.has('username')
      ? 'WHERE username = ? OR nama = ? ORDER BY (username = ?) DESC LIMIT 1'
      : 'WHERE nama = ? LIMIT 1';
    const params = this.userColumns.has('username')
      ? [trimmed, trimmed, trimmed]
      : [trimmed];

    const [rows] = await this.promisePool.query(`SELECT ${cols} FROM users ${whereClause}`, params);
    return this._normalizeUserRow(rows[0]);
  }

  async listUsers() {
    const safeCols = ['id', 'nama', 'username', 'role', 'status', 'created_at', 'last_login_at']
      .filter((col) => this.userColumns.has(col))
      .join(', ') || 'nama';
    const orderBy = this.userColumns.has('username') ? 'username' : 'nama';
    const [rows] = await this.promisePool.query(`SELECT ${safeCols} FROM users ORDER BY ${orderBy} ASC`);
    return rows.map((row) => {
      const normalized = this._normalizeUserRow(row);
      delete normalized.password;
      return normalized;
    });
  }

  async createUser({ nama, username, passwordHash, role = 'user', status = 'active' }) {
    const loginName = String(username || nama || '').trim();
    const displayName = String(nama || loginName).trim();

    const cols = ['nama', 'password'];
    const vals = [displayName, passwordHash];
    if (this.userColumns.has('username')) {
      cols.push('username');
      vals.push(loginName);
    }
    if (this.userColumns.has('role')) {
      cols.push('role');
      vals.push(this._toDbRole(role));
    }
    if (this.userColumns.has('status')) {
      cols.push('status');
      vals.push(this._toDbStatus(status));
    }
    const placeholders = cols.map(() => '?').join(', ');
    await this.promisePool.query(
      `INSERT INTO users (${cols.join(', ')}) VALUES (${placeholders})`,
      vals
    );
    const created = await this.getUserByName(loginName);
    if (created) delete created.password;
    return created;
  }

  async updateUser(loginId, updates) {
    const existing = await this.getUserByName(loginId);
    if (!existing) return null;

    const setClauses = [];
    const params = [];
    if (updates.role !== undefined && this.userColumns.has('role')) {
      setClauses.push('role = ?');
      params.push(this._toDbRole(updates.role));
    }
    if (updates.status !== undefined && this.userColumns.has('status')) {
      setClauses.push('status = ?');
      params.push(this._toDbStatus(updates.status));
    }
    if (updates.passwordHash !== undefined) {
      setClauses.push('password = ?');
      params.push(updates.passwordHash);
    }
    if (setClauses.length > 0) {
      const matchColumn = this.userColumns.has('username') ? 'username' : 'nama';
      params.push(existing[matchColumn]);
      await this.promisePool.query(
        `UPDATE users SET ${setClauses.join(', ')} WHERE ${matchColumn} = ?`,
        params
      );
    }
    const updated = await this.getUserByName(existing.username || existing.nama);
    if (updated) delete updated.password;
    return updated;
  }

  async deleteUser(loginId) {
    const existing = await this.getUserByName(loginId);
    if (!existing) return false;
    const matchColumn = this.userColumns.has('username') ? 'username' : 'nama';
    const [result] = await this.promisePool.query(
      `DELETE FROM users WHERE ${matchColumn} = ?`,
      [existing[matchColumn]]
    );
    return result.affectedRows > 0;
  }

  async touchLastLogin(loginId) {
    if (!this.userColumns.has('last_login_at')) return;
    try {
      const matchColumn = this.userColumns.has('username') ? 'username' : 'nama';
      await this.promisePool.query(
        `UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE ${matchColumn} = ?`,
        [loginId]
      );
    } catch (error) {
      console.warn('Gagal memperbarui last_login_at:', error.message);
    }
  }

  async getLatestSensorsByRegion(region) {
    const sql = `
      SELECT latest.id, latest.sensor_id, latest.wilayah, latest.suhu, latest.kelembapan, latest.asap, latest.udara, latest.waktu
      FROM data_sensor AS latest
      INNER JOIN (
        SELECT sensor_id, MAX(id) AS max_id
        FROM data_sensor
        WHERE wilayah = ? OR wilayah LIKE CONCAT(?, ' %')
        GROUP BY sensor_id
      ) AS newest ON latest.id = newest.max_id
      ORDER BY latest.sensor_id ASC
    `;
    const [rows] = await this.promisePool.query(sql, [region, region]);
    return rows;
  }

  async getHistoryByRegion(region) {
    const sql = `
      SELECT id, sensor_id, wilayah, suhu, kelembapan, asap, udara, waktu
      FROM data_sensor
      WHERE wilayah = ? OR wilayah LIKE CONCAT(?, ' %')
      ORDER BY waktu DESC, id DESC
    `;
    const [rows] = await this.promisePool.query(sql, [region, region]);
    return rows;
  }

  async getAllHistory() {
    const sql = `
      SELECT id, sensor_id, wilayah, suhu, kelembapan, asap, udara, waktu
      FROM data_sensor
      ORDER BY waktu DESC, id DESC
    `;
    const [rows] = await this.promisePool.query(sql);
    return rows;
  }

  async getAllRegionSummaries() {
    const [counts] = await this.promisePool.query(
      'SELECT wilayah, COUNT(*) AS totalRecords FROM data_sensor WHERE wilayah IS NOT NULL GROUP BY wilayah'
    );

    const [latestRows] = await this.promisePool.query(`
      SELECT latest.id, latest.sensor_id, latest.wilayah, latest.suhu, latest.kelembapan, latest.asap, latest.udara, latest.waktu
      FROM data_sensor AS latest
      INNER JOIN (
        SELECT wilayah, sensor_id, MAX(id) AS max_id
        FROM data_sensor
        WHERE wilayah IS NOT NULL AND sensor_id IS NOT NULL
        GROUP BY wilayah, sensor_id
      ) AS newest ON latest.id = newest.max_id
      ORDER BY latest.sensor_id ASC
    `);

    return REGIONS.map((region) => {
      const sensors = latestRows.filter((row) => matchesCanonicalRegion(row.wilayah, region));
      const totalRecords = counts
        .filter((item) => matchesCanonicalRegion(item.wilayah, region))
        .reduce((sum, item) => sum + Number(item.totalRecords || 0), 0);
      return {
        wilayah: region,
        sensorCount: sensors.length,
        totalRecords,
        sensors
      };
    });
  }

  async insertSensorReading({ sensor_id, wilayah, suhu, kelembapan, asap, udara }) {
    const sql = 'INSERT INTO data_sensor (sensor_id, wilayah, suhu, kelembapan, asap, udara, waktu) VALUES (?, ?, ?, ?, ?, ?, NOW())';
    const [result] = await this.promisePool.query(sql, [sensor_id, wilayah, suhu, kelembapan, asap, udara]);
    return {
      id: result.insertId,
      sensor_id,
      wilayah,
      suhu,
      kelembapan,
      asap,
      udara,
      waktu: new Date().toISOString()
    };
  }

  async deleteSensorReading(id) {
    const [result] = await this.promisePool.query('DELETE FROM data_sensor WHERE id = ?', [Number(id)]);
    return result.affectedRows > 0;
  }

  async insertSecurityLog({ eventType, username = null, ip = null, detail = '' }) {
    if (!this.hasSecurityLogsTable) return;
    try {
      await this.promisePool.query(
        'INSERT INTO security_logs (event_type, username, ip, detail) VALUES (?, ?, ?, ?)',
        [eventType, username, ip, String(detail || '').slice(0, 500)]
      );
    } catch (error) {
      console.warn('Gagal menulis security_logs:', error.message);
    }
  }

  async getSecurityLogs(limit = 50) {
    if (!this.hasSecurityLogsTable) return [];
    const [rows] = await this.promisePool.query(
      'SELECT id, event_type, username, ip, detail, created_at FROM security_logs ORDER BY id DESC LIMIT ?',
      [Number(limit)]
    );
    return rows;
  }
}

function createDatabaseStore() {
  return isMysqlConfigured() ? new MysqlStore() : new LocalJsonStore();
}

module.exports = {
  createDatabaseStore,
  isMysqlConfigured,
  LocalJsonStore,
  MysqlStore
};
