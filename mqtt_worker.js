const mqtt = require('mqtt');
const mysql = require('mysql2');

const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT) || 3306,
  waitForConnections: true,
  connectionLimit: 10
});

// Uji koneksi pool ke database saat startup
db.getConnection((err, conn) => {
  if (err) {
    console.error('Gagal terhubung ke MySQL:', err.message);
  } else {
    console.log('Pool MySQL terhubung ke database:', process.env.DB_NAME || '(default)');
    conn.release();
  }
});

const client = mqtt.connect('mqtt://broker.hivemq.com');
const TOPIK_MQTT = 'poltekba/2te2/sensor';
const KELOMPOK_VALID = new Set([
  'Balikpapan Utara 1',
  'Balikpapan Utara 2',
  'Balikpapan Selatan',
  'Balikpapan Tengah',
  'Balikpapan Barat',
  'Balikpapan Kota 1',
  'Balikpapan Kota 2'
]);

client.on('connect', () => {
  console.log('Terhubung ke MQTT Broker!');
  client.subscribe(TOPIK_MQTT);
});

client.on('error', (err) => {
  console.error('Error MQTT:', err.message);
});

client.on('message', (topic, message) => {
  try {
    const data = JSON.parse(message.toString());

    const sensorId = typeof data.sensor_id === 'string' ? data.sensor_id.trim() : '';
    const kelompok = typeof data.wilayah === 'string' ? data.wilayah.trim() : '';
    const rawValues = [data.suhu, data.asap, data.udara];
    const values = rawValues.map(Number);
    const hasValidReadings = rawValues.every((value) =>
      value !== null && value !== undefined && String(value).trim() !== ''
    ) && values.every(Number.isFinite);

    // Kelembapan bersifat opsional agar kelompok lain yang belum mengirimnya tetap bisa masuk
    const rawHumidity = data.kelembapan;
    const humidity = Number(rawHumidity);
    const hasHumidity = rawHumidity !== null && rawHumidity !== undefined && String(rawHumidity).trim() !== ''
      && Number.isFinite(humidity) && humidity >= 0 && humidity <= 100;

    if (sensorId && KELOMPOK_VALID.has(kelompok) && hasValidReadings) {
      const [suhu, asap, udara] = values;
      const sql = hasHumidity
        ? 'INSERT INTO data_sensor (sensor_id, wilayah, suhu, kelembapan, asap, udara) VALUES (?, ?, ?, ?, ?, ?)'
        : 'INSERT INTO data_sensor (sensor_id, wilayah, suhu, asap, udara) VALUES (?, ?, ?, ?, ?)';
      const params = hasHumidity
        ? [sensorId, kelompok, suhu, humidity, asap, udara]
        : [sensorId, kelompok, suhu, asap, udara];
      db.query(sql, params, (err) => {
        if (err) console.error('Gagal simpan ke MySQL:', err.message);
        else console.log(`Data sensor ${sensorId} (${kelompok}) tersimpan!`);
      });
    } else {
      console.error('Format data sensor salah; diperlukan sensor_id, wilayah yang valid, suhu, asap, dan udara:', message.toString());
    }
  } catch (e) {
    console.error('Format pesan MQTT salah (harus JSON):', message.toString());
  }
});

module.exports = db;