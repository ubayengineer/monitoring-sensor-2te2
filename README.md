# Sensorly — Monitoring Sensor 6 Kecamatan Balikpapan

Sensorly adalah platform pemantauan data sensor lingkungan (suhu, asap, dan kualitas udara) yang tersebar di enam kecamatan Kota Balikpapan:

- **Balikpapan Utara**
- **Balikpapan Selatan**
- **Balikpapan Timur**
- **Balikpapan Barat**
- **Balikpapan Tengah**
- **Balikpapan Kota**

## Fitur Utama

1. **Landing Page & Sidebar Navigasi (`/`)**
   - Penjelasan singkat sistem monitoring sensor dan peta interaktif per kecamatan.
   - Sidebar berisi pilihan **Beranda**, **Portofolio** (`/portofolio`), **Dashboard** (`/dashboard`), dan **Lokasi** (sub-menu 6 kecamatan Balikpapan).
2. **Autentikasi & Pengamanan Anti Brute Force (`/login`)**
   - Akses dashboard dilindungi cookie sesi `HttpOnly`, `SameSite=Strict`, bertanda tangan HMAC-SHA256.
   - Password di-hash menggunakan `bcryptjs`.
   - Proteksi anti brute force membatasi percobaan login gagal per akun+IP (maksimal 5 kali dalam 15 menit) dan per IP (maksimal 15 kali dalam 15 menit), mengembalikan HTTP `429` dengan header `Retry-After` serta penguncian bertahap.
3. **Pemisahan Dashboard User dan Admin**
   - **Dashboard User (`/dashboard/user`) — Akses Terbatas**: menampilkan ringkasan 6 kecamatan, kartu sensor terkini, grafik tren, dan tabel riwayat secara baca-saja.
   - **Dashboard Admin (`/dashboard/admin`) — Akses Luas**: memiliki seluruh fitur monitoring plus ekspor CSV (`/api/download`), penghapusan rekaman sensor, **peninjauan & manajemen akun** (buat akun, ubah peran `user`/`admin`, aktifkan/tangguhkan akun, buka kunci login, hapus akun), serta **audit log keamanan & blokir brute force**.

## Menjalankan Aplikasi

### Mode Penyimpanan Lokal (Tanpa MySQL)

Jika variabel `DB_HOST` dan `DB_NAME` belum diatur, server otomatis berjalan dalam mode penyimpanan lokal (`data/local_db.json`) dengan data awal sensor untuk 6 kecamatan Balikpapan serta akun demo bawaan:

- **Admin**: `admin` / `AdminSensorly!23`
- **User**: `user` / `UserSensorly!23`

Jalankan:

```sh
npm install
npm start
```

### Mode Produksi / Clever Cloud (MySQL + MQTT)

Salin `.env.example` menjadi `.env` lalu atur variabel berikut:

- `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_NAME`, `DB_PORT` (sudah mendukung koneksi MySQL Clever Cloud dengan `DB_CONNECTION_LIMIT=3`)
- `SESSION_SECRET` (nilai acak minimal 32 karakter)
- `PORT` (opsional, default `8080`)
- `MQTT_BROKER` (opsional, default `mqtt://broker.hivemq.com`)
- `MQTT_TOPIC` (opsional, default `poltekba/2te2/sensor`)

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

Payload MQTT yang diterima:

```json
{"sensor_id":"TIMUR-01","wilayah":"Balikpapan Timur","suhu":29.4,"asap":85,"udara":72}
```

## Pengujian

```sh
npm test
```
