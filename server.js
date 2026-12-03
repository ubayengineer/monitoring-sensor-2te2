const express = require('express');
const path = require('path');
const db = require('./mqtt_worker'); // Menjalankan penerima MQTT otomatis

const app = express();
const PORT = process.env.PORT || 8080;

// Menyajikan file tampilan web buatan temanmu dari folder /public
app.use(express.static(path.join(__dirname, 'public')));

// API untuk diambil oleh teman Frontend (Data terbaru tiap kelompok 1-6)
app.get('/api/sensor', (req, res) => {
  const sql = `
    SELECT t1.* FROM data_sensor t1
    INNER JOIN (
      SELECT kelompok, MAX(id) as max_id FROM data_sensor GROUP BY kelompok
    ) t2 ON t1.id = t2.max_id
    ORDER BY t1.kelompok ASC
  `;
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// API Download Laporan CSV/Excel
app.get('/api/download', (req, res) => {
  db.query('SELECT * FROM data_sensor ORDER BY waktu DESC', (err, rows) => {
    if (err) return res.status(500).send('Gagal mengambil data');
    let csv = 'ID,Kelompok,Suhu,Asap,Udara,Waktu\n';
    rows.forEach(r => {
      csv += `${r.id},${r.kelompok},${r.suhu},${r.asap},${r.udara},${r.waktu}\n`;
    });
    res.header('Content-Type', 'text/csv');
    res.attachment('laporan_sensor.csv');
    res.send(csv);
  });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});