const mqtt = require('mqtt');
const mysql = require('mysql2');

const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT || 3306,
  waitForConnections: true,
  connectionLimit: 10
});

// Sambungkan ke MQTT broker publik.
const client = mqtt.connect('mqtt://://hivemq.com');
const TOPIK_MQTT = 'poltekba/2te2/sensor'; // Boleh diganti sesuai kesepakatan kelas
const REGIONS = new Set([
  'Balikpapan Utara',
  'Balikpapan Selatan',
  'Balikpapan Kota',
  'Balikpapan Tengah',
  'Balikpapan Barat'
]);

client.on('connect', () => {
  console.log('Terhubung ke MQTT Broker!');
  client.subscribe(TOPIK_MQTT);
});

client.on('message', (topic, message) => {
  try {
    const data = JSON.parse(message.toString());

    const sensorId = typeof data.sensor_id === 'string' ? data.sensor_id.trim() : '';
    const rawValues = [data.suhu, data.asap, data.udara];
    const values = rawValues.map(Number);
    const hasValidReadings = rawValues.every((value) =>
      value !== null && value !== undefined && String(value).trim() !== ''
    ) && values.every(Number.isFinite);
    if (sensorId && REGIONS.has(data.wilayah) && hasValidReadings) {
      const sql = 'INSERT INTO data_sensor (sensor_id, wilayah, suhu, asap, udara) VALUES (?, ?, ?, ?, ?)';
      db.query(sql, [sensorId, data.wilayah, ...values], (err) => {
        if (err) console.error('Gagal simpan ke MySQL:', err);
        else console.log(`Data sensor ${sensorId} (${data.wilayah}) tersimpan!`);
      });
    } else {
      console.error('Format data sensor salah; diperlukan sensor_id, wilayah yang valid, suhu, asap, dan udara:', message.toString());
    }
  } catch (e) {
    console.error('Format pesan MQTT salah (harus JSON):', message.toString());
  }
});

module.exports = db;