const crypto = require('crypto');
const bcrypt = require('bcryptjs');

// Precomputed valid bcrypt hash used only to equalize timing when username does not exist.
const DUMMY_PASSWORD_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8l1Q6Q2V5l2N5sW1k2hJ2P1s8rA8bK';

const DEFAULT_CONFIG = {
  windowMs: 15 * 60 * 1000,
  maxAccountFailures: 5,
  baseAccountLockMs: 5 * 60 * 1000,
  maxAccountLockMs: 30 * 60 * 1000,
  maxIpFailures: 15,
  ipLockMs: 10 * 60 * 1000
};

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  const raw = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return String(raw).replace(/^::ffff:/, '');
}

function normalizeUsername(username) {
  return typeof username === 'string' ? username.trim().toLowerCase() : '';
}

class LoginRateLimiter {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.accountAttempts = new Map();
    this.ipAttempts = new Map();
  }

  _pruneWindow(entry, now) {
    if (!entry) return;
    const cutoff = now - this.config.windowMs;
    entry.failures = entry.failures.filter((ts) => ts > cutoff);
  }

  _pruneExpired(now = Date.now()) {
    for (const [key, entry] of this.accountAttempts.entries()) {
      this._pruneWindow(entry, now);
      if (!entry.failures.length && (!entry.lockedUntil || entry.lockedUntil <= now)) {
        this.accountAttempts.delete(key);
      }
    }
    for (const [key, entry] of this.ipAttempts.entries()) {
      this._pruneWindow(entry, now);
      if (!entry.failures.length && (!entry.lockedUntil || entry.lockedUntil <= now)) {
        this.ipAttempts.delete(key);
      }
    }
  }

  _accountKey(ip, username) {
    return `${ip}::${normalizeUsername(username)}`;
  }

  check(ip, username, now = Date.now()) {
    this._pruneExpired(now);

    const ipEntry = this.ipAttempts.get(ip);
    if (ipEntry && ipEntry.lockedUntil > now) {
      return {
        allowed: false,
        scope: 'ip',
        retryAfterSeconds: Math.max(1, Math.ceil((ipEntry.lockedUntil - now) / 1000)),
        lockedUntil: new Date(ipEntry.lockedUntil).toISOString()
      };
    }

    const normalized = normalizeUsername(username);
    if (normalized) {
      const accountEntry = this.accountAttempts.get(this._accountKey(ip, normalized));
      if (accountEntry && accountEntry.lockedUntil > now) {
        return {
          allowed: false,
          scope: 'account',
          retryAfterSeconds: Math.max(1, Math.ceil((accountEntry.lockedUntil - now) / 1000)),
          lockedUntil: new Date(accountEntry.lockedUntil).toISOString()
        };
      }
    }

    return { allowed: true };
  }

  recordFailure(ip, username, now = Date.now()) {
    this._pruneExpired(now);

    const normalized = normalizeUsername(username);
    const key = this._accountKey(ip, normalized);
    const accountEntry = this.accountAttempts.get(key) || {
      ip,
      username: normalized,
      failures: [],
      lockCount: 0,
      lockedUntil: 0
    };
    this._pruneWindow(accountEntry, now);
    accountEntry.failures.push(now);

    let locked = false;
    let retryAfterSeconds = 0;
    let lockedUntil = null;
    let scope = null;

    if (accountEntry.failures.length >= this.config.maxAccountFailures) {
      accountEntry.lockCount += 1;
      const multiplier = Math.pow(2, Math.max(0, accountEntry.lockCount - 1));
      const duration = Math.min(this.config.maxAccountLockMs, this.config.baseAccountLockMs * multiplier);
      accountEntry.lockedUntil = now + duration;
      accountEntry.failures = [];
      locked = true;
      scope = 'account';
      retryAfterSeconds = Math.ceil(duration / 1000);
      lockedUntil = new Date(accountEntry.lockedUntil).toISOString();
    }
    this.accountAttempts.set(key, accountEntry);

    const ipEntry = this.ipAttempts.get(ip) || {
      ip,
      failures: [],
      lockedUntil: 0
    };
    this._pruneWindow(ipEntry, now);
    ipEntry.failures.push(now);
    if (ipEntry.failures.length >= this.config.maxIpFailures) {
      ipEntry.lockedUntil = Math.max(ipEntry.lockedUntil, now + this.config.ipLockMs);
      ipEntry.failures = [];
      if (!locked) {
        locked = true;
        scope = 'ip';
        retryAfterSeconds = Math.ceil((ipEntry.lockedUntil - now) / 1000);
        lockedUntil = new Date(ipEntry.lockedUntil).toISOString();
      }
    }
    this.ipAttempts.set(ip, ipEntry);

    const remainingAttempts = locked
      ? 0
      : Math.max(0, this.config.maxAccountFailures - accountEntry.failures.length);

    return {
      locked,
      scope,
      retryAfterSeconds,
      lockedUntil,
      remainingAttempts
    };
  }

  recordSuccess(ip, username) {
    const normalized = normalizeUsername(username);
    if (normalized) {
      this.accountAttempts.delete(this._accountKey(ip, normalized));
    }
    const ipEntry = this.ipAttempts.get(ip);
    if (ipEntry && ipEntry.failures.length > 0) {
      ipEntry.failures = ipEntry.failures.slice(-2);
    }
  }

  unlockAccount(username) {
    const normalized = normalizeUsername(username);
    if (!normalized) return 0;
    let removed = 0;
    for (const [key, entry] of this.accountAttempts.entries()) {
      if (entry.username === normalized) {
        this.accountAttempts.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  unlockByKey(lockKey) {
    if (typeof lockKey !== 'string') return false;
    if (lockKey.startsWith('ip:')) {
      return this.ipAttempts.delete(lockKey.slice(3));
    }
    if (lockKey.startsWith('acc:')) {
      return this.accountAttempts.delete(lockKey.slice(4));
    }
    return false;
  }

  isAccountLocked(username, now = Date.now()) {
    const normalized = normalizeUsername(username);
    if (!normalized) return false;
    for (const entry of this.accountAttempts.values()) {
      if (entry.username === normalized && entry.lockedUntil > now) {
        return true;
      }
    }
    return false;
  }

  getActiveLocks(now = Date.now()) {
    this._pruneExpired(now);
    const locks = [];

    for (const [key, entry] of this.accountAttempts.entries()) {
      if (entry.lockedUntil > now) {
        locks.push({
          key: `acc:${key}`,
          scope: 'account',
          ip: entry.ip,
          username: entry.username,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
          lockedUntil: new Date(entry.lockedUntil).toISOString(),
          lockCount: entry.lockCount
        });
      }
    }

    for (const [ip, entry] of this.ipAttempts.entries()) {
      if (entry.lockedUntil > now) {
        locks.push({
          key: `ip:${ip}`,
          scope: 'ip',
          ip,
          username: null,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
          lockedUntil: new Date(entry.lockedUntil).toISOString(),
          lockCount: 1
        });
      }
    }

    return locks.sort((a, b) => b.retryAfterSeconds - a.retryAfterSeconds);
  }
}

async function verifyPasswordConstantTime(password, storedHash) {
  if (typeof storedHash === 'string' && storedHash.startsWith('$2')) {
    return bcrypt.compare(password, storedHash);
  }

  // Keep timing uniform against dummy bcrypt hash while supporting legacy unhashed rows if present.
  await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
  if (typeof storedHash !== 'string' || !storedHash.length) {
    return false;
  }

  const providedBuf = Buffer.from(String(password), 'utf8');
  const storedBuf = Buffer.from(storedHash, 'utf8');
  if (providedBuf.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, storedBuf);
}

module.exports = {
  LoginRateLimiter,
  getClientIp,
  normalizeUsername,
  verifyPasswordConstantTime
};
