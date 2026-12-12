# SensorTE2 — Monitoring Sensor Kota Balikpapan

SensorTE2 adalah platform pemantauan suhu, kelembapan, gas/asap, dan debu PM2.5 dari titik-titik sensor yang direncanakan di enam kecamatan Kota Balikpapan, termasuk rumah masing-masing kelompok proyek:

- **Balikpapan Utara**
- **Balikpapan Selatan**
- **Balikpapan Timur**
- **Balikpapan Barat**
- **Balikpapan Tengah**
- **Balikpapan Kota**

## Fitur Utama

- **Frontend React**
  - Halaman beranda, portofolio, login, dashboard User, dan dashboard Admin dirender sebagai aplikasi React.
  - Vite membangun frontend ke `dist/`; Express tetap menangani API, autentikasi, dan kontrol akses halaman.
1. **Landing Page & Sidebar Navigasi (`/`)**
   - Penjelasan singkat sistem monitoring sensor dan peta Google Maps.
   - Sidebar berisi pilihan **Beranda**, **Portofolio** (`/portofolio`), **Dashboard** (`/dashboard`), dan **Lokasi**. Setiap kecamatan membuka dashboard yang difilter ke wilayah tersebut, termasuk pembacaan sensor dan grafik riwayat.
2. **Autentikasi & Pengamanan Anti Brute Force (`/login`)**
   - Akses dashboard dilindungi cookie sesi `HttpOnly`, `SameSite=Strict`, bertanda tangan HMAC-SHA256.
   - Password di-hash menggunakan `bcryptjs`.
   - Login dilindungi Cloudflare Turnstile; verifikasi token dilakukan server-side.
   - Proteksi anti brute force membatasi percobaan login gagal per akun+IP (maksimal 5 kali dalam 15 menit) dan per IP (maksimal 15 kali dalam 15 menit), mengembalikan HTTP `429` dengan header `Retry-After` serta penguncian bertahap.
3. **Pemisahan Dashboard User dan Admin**
   - **Dashboard User (`/dashboard/user`) — Akses Terbatas**: menampilkan ringkasan 6 kecamatan, kartu sensor terkini, grafik tren, dan tabel riwayat secara baca-saja.
   - **Dashboard Admin (`/dashboard/admin`) — Akses Luas**: memiliki seluruh fitur monitoring plus ekspor CSV (`/api/download`), penghapusan rekaman sensor, **peninjauan & manajemen akun** (buat akun, ubah peran `user`/`admin`, aktifkan/tangguhkan akun, buka kunci login, hapus akun), serta **audit log keamanan & blokir brute force**.

## Menjalankan Aplikasi

### Mode Penyimpanan Lokal (Tanpa MySQL)

Jika variabel `DB_HOST` dan `DB_NAME` belum diatur, server otomatis berjalan dalam mode penyimpanan lokal (`data/local_db.json`) dengan data awal sensor untuk 6 kecamatan Balikpapan serta akun demo bawaan:

- **Admin**: `admin` / `AdminSensorTE2!23`
- **User**: `user` / `UserSensorTE2!23`

Build lalu jalankan:

```sh
npm install
npm run build
npm start
```

Untuk pengembangan dengan hot reload, jalankan backend dan frontend pada dua terminal:

```sh
# Terminal 1 — API Express
npm run dev:server

# Terminal 2 — Vite + React
npm run dev
```

Frontend tersedia di `http://localhost:5173`; permintaan `/api` diteruskan ke Express di port `8080`.

### Mode Produksi / Clever Cloud (MySQL + MQTT)

Salin `.env.example` menjadi `.env` lalu atur variabel berikut:

- `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_NAME`, `DB_PORT` (sudah mendukung koneksi MySQL Clever Cloud dengan `DB_CONNECTION_LIMIT=3`)
- `SESSION_SECRET` (nilai acak minimal 32 karakter)
- `CLOUDFLARE_TURNSTILE_SITE_KEY` dan `CLOUDFLARE_TURNSTILE_SECRET_KEY` (wajib pada production; gunakan key Turnstile yang domainnya sudah dikonfigurasi di Cloudflare)
- `PORT` (opsional, default `8080`)
- `MQTT_BROKER` (opsional, default `mqtt://broker.hivemq.com`)
- `MQTT_TOPIC` (opsional, default `poltekba/2te2/sensor`)

Cloudflare Turnstile dinonaktifkan untuk development hanya jika kedua key tidak diisi. Pada production, server menolak berjalan tanpa site key dan secret key; jangan pernah mengekspos secret key ke browser.

### Deploy di Azure App Service

Untuk aplikasi `monitoring-sensor-kelas`, tambahkan hostname berikut pada daftar domain widget Cloudflare Turnstile (tanpa protokol atau path):

```text
monitoring-sensor-kelas-a4htevgwd2fpcvgk.eastasia-01.azurewebsites.net
```

Di Azure Portal, buka **App Services → monitoring-sensor-kelas → Settings → Environment variables → App settings**. Tambahkan:

- `CLOUDFLARE_TURNSTILE_SITE_KEY` — Site Key dari widget Cloudflare.
- `CLOUDFLARE_TURNSTILE_SECRET_KEY` — Secret Key dari widget Cloudflare.
- `NODE_ENV` — `production`.
- `SESSION_SECRET` — secret acak minimal 32 karakter.
- Variabel `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_NAME`, dan `DB_PORT` jika memakai MySQL.

Simpan perubahan lalu restart aplikasi (Azure biasanya melakukan restart setelah App Settings disimpan). Jangan masukkan Secret Key ke source code atau HTML. Peta Google Maps saat ini memakai URL embed dan tidak memerlukan Google Maps API key.

Kompatibilitas skema MySQL Clever Cloud yang didukung secara otomatis:
- `users`: mendukung kolom `username`, `nama`, `password` (bcrypt maupun legacy), `role` (`enum('owner','pengguna')` otomatis dipetakan ke `admin`/`user`), `status` (`enum('Acc','Reject','Pending')` otomatis dipetakan ke `active`/`suspended`/`pending`), `created_at`, `last_login_at`.
- `data_sensor`: `id`, `sensor_id`, `wilayah`, `suhu`, `kelembapan`, `asap`, `udara`, `waktu` (pembacaan wilayah seperti `Balikpapan Utara 1`/`2` dan `Balikpapan Kota 1`/`2` otomatis dikelompokkan ke kecamatan induknya).
- `security_logs`: `id`, `event_type`, `username`, `ip`, `detail`, `created_at`.

### Catatan Konfigurasi phpMyAdmin di XAMPP

Jika mengakses database Clever Cloud melalui phpMyAdmin di XAMPP (`Apache -> Config -> phpMyAdmin (config.inc.php)`), tambahkan blok berikut sebelum `?>`:

```php
$i++;
$cfg['Servers'][$i]['verbose'] = 'Database Sensor Online';
$cfg['Servers'][$i]['host'] = 'b0g03rc05jkxzdejyd7s-mysql.services.clever-cloud.com';
$cfg['Servers'][$i]['port'] = '3306';
$cfg['Servers'][$i]['auth_type'] = 'cookie';
```

Payload MQTT yang diterima dari ESP32 (diterbitkan setiap 10 detik ke `poltekba/2te2/sensor`):

```json
{"sensor_id":"UTARA-02","wilayah":"Balikpapan Utara 2","suhu":29.4,"kelembapan":65.2,"asap":85,"udara":72}
```

`suhu` menggunakan °C, `kelembapan` menggunakan persen, `asap` adalah skala gas MQ-2 hasil konversi firmware (0–500, bukan ADC mentah), dan `udara` adalah estimasi debu PM2.5 dalam µg/m³ dari GP2Y1010. Ambang status mengikuti firmware: suhu >32°C waspada dan >35°C bahaya; gas/asap >100 waspada dan >300 bahaya; PM2.5 >55 µg/m³ waspada dan >150 µg/m³ bahaya. Kelembapan ditampilkan tetapi tidak menentukan status alarm. Kolom `kelembapan` ditambahkan otomatis pada tabel MySQL lama; rekaman lama dibiarkan tanpa nilai kelembapan.

## Pengujian

```sh
npm test
```
