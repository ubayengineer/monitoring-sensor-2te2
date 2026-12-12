const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const { createApp } = require('../server');
const { LocalJsonStore } = require('../lib/db');
const { REGIONS } = require('../lib/regions');
const { parseSensorMessage } = require('../mqtt_worker');

function request(server, method, reqPath, options = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const headers = { ...(options.headers || {}) };
    let bodyString = null;

    if (options.body !== undefined) {
      bodyString = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyString);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method,
        headers
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch (e) {
            // Non-JSON body
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text,
            json
          });
        });
      }
    );

    req.on('error', reject);
    if (bodyString) req.write(bodyString);
    req.end();
  });
}

function extractCookie(setCookieHeader) {
  if (!Array.isArray(setCookieHeader) || !setCookieHeader.length) return '';
  return setCookieHeader[0].split(';')[0];
}

async function testTurnstileProtection(db) {
  const { app } = createApp({
    db,
    sessionSecret: 'test-turnstile-session-secret-with-at-least-32-chars',
    turnstileSiteKey: 'test-turnstile-site-key',
    turnstileSecretKey: 'test-turnstile-secret-key',
    verifyTurnstileToken: async ({ token, secretKey }) =>
      token === 'valid-token' && secretKey === 'test-turnstile-secret-key'
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const authInfo = await request(server, 'GET', '/api/auth-info');
    assert.deepStrictEqual(authInfo.json.turnstile, {
      enabled: true,
      siteKey: 'test-turnstile-site-key'
    });

    const missingToken = await request(server, 'POST', '/api/login', {
      body: { nama: 'admin', password: 'AdminSensorTE2!23' }
    });
    assert.strictEqual(missingToken.status, 400);

    const invalidToken = await request(server, 'POST', '/api/login', {
      body: { nama: 'admin', password: 'AdminSensorTE2!23', turnstileToken: 'invalid-token' }
    });
    assert.strictEqual(invalidToken.status, 403);

    const validToken = await request(server, 'POST', '/api/login', {
      body: { nama: 'admin', password: 'AdminSensorTE2!23', turnstileToken: 'valid-token' }
    });
    assert.strictEqual(validToken.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runTests() {
  const firmwareReading = parseSensorMessage(JSON.stringify({
    sensor_id: 'UTARA-02',
    wilayah: 'Balikpapan Utara 2',
    suhu: 29.4,
    kelembapan: 65.2,
    asap: 85,
    udara: 72
  }));
  assert.deepStrictEqual(firmwareReading, {
    sensor_id: 'UTARA-02',
    wilayah: 'Balikpapan Utara 2',
    suhu: 29.4,
    kelembapan: 65.2,
    asap: 85,
    udara: 72
  });
  assert.throws(() => parseSensorMessage(JSON.stringify({
    sensor_id: 'UTARA-02',
    wilayah: 'Balikpapan Utara 2',
    suhu: 29.4,
    asap: 85,
    udara: 72
  })), /kelembapan/);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensorte2-test-'));
  const tempDbPath = path.join(tempDir, 'test_db.json');
  const db = new LocalJsonStore(tempDbPath);
  await db.init();
  await db.insertSensorReading(firmwareReading);

  const { app } = createApp({
    db,
    sessionSecret: 'test-session-secret-with-at-least-32-chars',
    turnstileSiteKey: '',
    turnstileSecretKey: '',
    rateLimiterConfig: {
      maxAccountFailures: 3,
      baseAccountLockMs: 60000,
      maxIpFailures: 10
    }
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // 1. React app shell, frontend bundle, and Google Maps implementation
    const home = await request(server, 'GET', '/');
    assert.strictEqual(home.status, 200);
    assert(home.text.includes('id="root"'));
    assert(/no-store/i.test(home.headers['cache-control'] || ''), 'React app shell must not be cached');
    const publicStyles = await request(server, 'GET', '/css/styles.css');
    assert.strictEqual(publicStyles.status, 200);
    assert(/\.map-card\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s.test(publicStyles.text));
    const appScript = home.text.match(/src="([^"]+\.js)"/);
    assert(appScript, 'React bundle is missing from the app shell');
    const frontendBundle = await request(server, 'GET', appScript[1]);
    assert.strictEqual(frontendBundle.status, 200);
    assert(frontendBundle.text.includes('maps.google.com/maps'));
    assert(frontendBundle.text.includes('challenges.cloudflare.com'));
    assert(frontendBundle.text.includes('/dashboard?wilayah='));
    for (const region of REGIONS) {
      assert(frontendBundle.text.includes(region), `React app missing region ${region}`);
    }
    assert.strictEqual(REGIONS.length, 6);

    const portfolio = await request(server, 'GET', '/portofolio');
    assert.strictEqual(portfolio.status, 200);
    assert(portfolio.text.includes('id="root"'));

    const loginPage = await request(server, 'GET', '/login');
    assert.strictEqual(loginPage.status, 200);
    assert(loginPage.text.includes('id="root"'));

    const unknownPage = await request(server, 'GET', '/not-a-page');
    assert.strictEqual(unknownPage.status, 200);
    assert(unknownPage.text.includes('id="root"'));
    const unknownApi = await request(server, 'GET', '/api/not-a-route');
    assert.strictEqual(unknownApi.status, 404);

    // 2. Dashboard routes require authentication
    const dashAnon = await request(server, 'GET', '/dashboard');
    assert.strictEqual(dashAnon.status, 302);
    assert(dashAnon.headers.location.startsWith('/login'));

    const sensorAnon = await request(server, 'GET', '/api/sensor?wilayah=Balikpapan%20Timur');
    assert.strictEqual(sensorAnon.status, 401);

    // 3. Anti-brute-force protection (3 failures configured in test -> 4th blocked with 429)
    for (let i = 0; i < 2; i += 1) {
      const failRes = await request(server, 'POST', '/api/login', {
        body: { nama: 'user', password: 'wrong-password' }
      });
      assert.strictEqual(failRes.status, 401);
    }

    const lockedRes = await request(server, 'POST', '/api/login', {
      body: { nama: 'user', password: 'wrong-password' }
    });
    assert.strictEqual(lockedRes.status, 429);
    assert.strictEqual(lockedRes.json.locked, true);
    assert(lockedRes.headers['retry-after']);

    // Even correct password is blocked while account is locked
    const blockedValidRes = await request(server, 'POST', '/api/login', {
      body: { nama: 'user', password: 'UserSensorTE2!23' }
    });
    assert.strictEqual(blockedValidRes.status, 429);

    // 4. Login as Admin -> wide access, unlock user, review accounts, security logs, export CSV
    const adminLogin = await request(server, 'POST', '/api/login', {
      body: { nama: 'admin', password: 'AdminSensorTE2!23' }
    });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(adminLogin.json.role, 'admin');
    assert.strictEqual(adminLogin.json.redirectTo, '/dashboard/admin');
    const adminCookie = extractCookie(adminLogin.headers['set-cookie']);

    const adminPage = await request(server, 'GET', '/dashboard/admin', {
      headers: { Cookie: adminCookie }
    });
    assert.strictEqual(adminPage.status, 200);

    const securityRes = await request(server, 'GET', '/api/admin/security', {
      headers: { Cookie: adminCookie }
    });
    assert.strictEqual(securityRes.status, 200);
    assert(securityRes.json.locks.some((l) => l.username === 'user'));

    const unlockRes = await request(server, 'POST', '/api/admin/users/user/unlock', {
      headers: { Cookie: adminCookie },
      body: {}
    });
    assert.strictEqual(unlockRes.status, 200);

    // Admin creates a new user account
    const createUserRes = await request(server, 'POST', '/api/admin/users', {
      headers: { Cookie: adminCookie },
      body: { nama: 'operator_timur', password: 'Password123!', role: 'user', status: 'active' }
    });
    assert.strictEqual(createUserRes.status, 201);
    assert.strictEqual(createUserRes.json.user.role, 'user');

    // Admin exports CSV for Balikpapan Timur
    const csvRes = await request(server, 'GET', '/api/download?wilayah=Balikpapan%20Timur', {
      headers: { Cookie: adminCookie }
    });
    assert.strictEqual(csvRes.status, 200);
    assert(csvRes.text.includes('Balikpapan Timur'));
    assert(csvRes.text.includes('Kelembapan (%)'));

    // 5. Login as User -> restricted dashboard & forbidden from admin APIs
    const userLogin = await request(server, 'POST', '/api/login', {
      body: { nama: 'user', password: 'UserSensorTE2!23' }
    });
    assert.strictEqual(userLogin.status, 200);
    assert.strictEqual(userLogin.json.role, 'user');
    assert.strictEqual(userLogin.json.redirectTo, '/dashboard/user');
    const userCookie = extractCookie(userLogin.headers['set-cookie']);

    const regionDashboard = await request(server, 'GET', '/dashboard?wilayah=Balikpapan%20Timur', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(regionDashboard.status, 302);
    assert.strictEqual(regionDashboard.headers.location, '/dashboard/user?wilayah=Balikpapan%20Timur');

    const userDash = await request(server, 'GET', '/dashboard/user', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userDash.status, 200);

    const userReadingTimur = await request(server, 'GET', '/api/sensor?wilayah=Balikpapan%20Timur', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userReadingTimur.status, 200);
    assert(Array.isArray(userReadingTimur.json) && userReadingTimur.json.length > 0);
    assert(userReadingTimur.json.every((reading) => Number.isFinite(Number(reading.kelembapan))));

    const userReadingUtara = await request(server, 'GET', '/api/sensor?wilayah=Balikpapan%20Utara', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userReadingUtara.status, 200);
    assert(userReadingUtara.json.some((reading) =>
      reading.sensor_id === 'UTARA-02' &&
      reading.wilayah === 'Balikpapan Utara 2' &&
      Number(reading.kelembapan) === 65.2
    ));

    const userHistoryTimur = await request(server, 'GET', '/api/history?wilayah=Balikpapan%20Timur', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userHistoryTimur.status, 200);
    assert(Array.isArray(userHistoryTimur.json) && userHistoryTimur.json.length > 0);
    assert(userHistoryTimur.json.every((record) => record.wilayah === 'Balikpapan Timur' || record.wilayah.startsWith('Balikpapan Timur ')));
    assert(userHistoryTimur.json.every((record) => Number.isFinite(Number(record.kelembapan))));

    const userAdminPage = await request(server, 'GET', '/dashboard/admin', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userAdminPage.status, 302);
    assert.strictEqual(userAdminPage.headers.location, '/dashboard/user');

    const userAdminApi = await request(server, 'GET', '/api/admin/users', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userAdminApi.status, 403);

    const userDownloadBlocked = await request(server, 'GET', '/api/download?wilayah=Balikpapan%20Utara', {
      headers: { Cookie: userCookie }
    });
    assert.strictEqual(userDownloadBlocked.status, 403);

    // Admin suspends operator_timur and verifies login is denied
    const suspendRes = await request(server, 'PATCH', '/api/admin/users/operator_timur', {
      headers: { Cookie: adminCookie },
      body: { status: 'suspended' }
    });
    assert.strictEqual(suspendRes.status, 200);

    const suspendedLogin = await request(server, 'POST', '/api/login', {
      body: { nama: 'operator_timur', password: 'Password123!' }
    });
    assert.strictEqual(suspendedLogin.status, 403);

    await testTurnstileProtection(db);

    console.log('Semua pengujian lulus (Google Maps, Turnstile, anti-brute-force, dan user vs admin RBAC).');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((error) => {
  console.error('Pengujian gagal:', error);
  process.exit(1);
});
