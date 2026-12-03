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

// Sambungkan ke MQTT Broker Publik (Sepakati topik ini dengan 6 kelompok)
const client = mqtt.connect('mqtt://://hivemq.com');
const TOPIK_MQTT = 'poltekba/2te2/sensor'; // Boleh diganti sesuai kesepakatan kelas

client.on('connect', () => {
  console.log('Terhubung ke MQTT Broker!');
  client.subscribe(TOPIK_MQTT);
});

client.on('message', (topic, message) => {
  try {
    // Format JSON yang wajib dikirim alat: {"kelompok":1,"suhu":28.5,"asap":120,"udara":80}
    const data = JSON.parse(message.toString());
    
    if (data.kelompok && data.suhu !== undefined && data.asap !== undefined && data.udara !== undefined) {
      const sql = 'INSERT INTO data_sensor (kelompok, suhu, asap, udara) VALUES (?, ?, ?, ?)';
      db.query(sql, [data.kelompok, data.suhu, data.asap, data.udara], (err) => {
        if (err) console.error('Gagal simpan ke MySQL:', err);
        else console.log(`Data Kelompok ${data.kelompok} tersimpan!`);
      });
    }
  } catch (e) {
    console.error('Format pesan MQTT salah (harus JSON):', message.toString());
  }
});

module.exports = db;