# Sensor 2TE2 — Monitoring Sensor Kelas

Sensor 2TE2 menerima pembacaan sensor melalui MQTT, menyimpan data ke MySQL, dan menyediakan dashboard per wilayah Balikpapan.

## Menjalankan aplikasi

Atur environment variable berikut sebelum menjalankan server:

- `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_NAME`, dan `DB_PORT` untuk koneksi MySQL.
- `SESSION_SECRET` dengan nilai acak minimal 32 karakter untuk menandatangani cookie sesi.
- `PORT` (opsional; default `8080`).

Buat secret sesi, lalu simpan sebagai environment variable server:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Jalankan `npm install`, kemudian `npm start`. Halaman beranda tersedia di `/`, login di `/login`, dan dashboard yang dilindungi login di `/dashboard`. Sesi login berlaku selama delapan jam; cookie menggunakan `HttpOnly` dan `SameSite=Strict`, serta `Secure` ketika `NODE_ENV=production`.

## Tabel akun login

Dashboard memakai tabel MySQL yang sudah ada dengan kolom `nama` dan `password`. Kolom `password` harus berisi hash bcrypt, bukan password teks biasa. Akun dibuat atau dikelola melalui proses administrasi database yang sudah digunakan proyek.

## Data sensor per wilayah

Data baru perlu memiliki kolom `sensor_id` yang stabil untuk tiap perangkat dan `wilayah` untuk salah satu nama berikut:

- `Balikpapan Utara`
- `Balikpapan Selatan`
- `Balikpapan Kota`
- `Balikpapan Tengah`
- `Balikpapan Barat`

Tambahkan kolom tersebut ke tabel `data_sensor` sebelum menjalankan versi dashboard ini:

```sql
ALTER TABLE data_sensor
  ADD COLUMN sensor_id VARCHAR(100) NULL,
  ADD COLUMN wilayah VARCHAR(50) NULL;
```

Kolom `id` dan `waktu` tetap digunakan oleh API untuk urutan rekaman dan waktu pembacaan. Rekaman lama yang belum mempunyai `sensor_id` dan `wilayah` tidak akan muncul di tab wilayah sampai data historisnya dipetakan. Kode aplikasi tidak menghapus atau mengubah kolom `kelompok`.

Payload MQTT baru:

```json
{"sensor_id":"UTARA-1","wilayah":"Balikpapan Utara","suhu":28.5,"asap":120,"udara":80}
```

Nilai `sensor_id` harus konsisten untuk alat yang sama. Wilayah divalidasi terhadap daftar nama di atas.

## Dashboard

Dashboard menampilkan pembacaan terbaru per `sensor_id`, grafik, dan riwayat seluruh rekaman wilayah terpilih. Riwayat ditampilkan 25 baris per halaman dan data terbaru diperbarui setiap 10 detik.

Ambang Aman/Waspada/Bahaya saat ini bersifat sementara dan hanya untuk prototipe. Suhu menggunakan rentang contoh; nilai mentah asap dan udara diasumsikan makin berisiko saat nilainya meningkat. Kalibrasikan di `public/js/dashboard.js` sesuai sensor, satuan, dan standar yang digunakan sebelum memakai status tersebut untuk keputusan keselamatan.