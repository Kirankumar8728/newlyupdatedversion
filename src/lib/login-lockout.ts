import fs from 'fs';
import path from 'path';
import type { NextRequest } from 'next/server';

export const MAX_FAILED_PASSWORD_ATTEMPTS = 3;
export const LOCKOUT_DURATION_MS = 2 * 60 * 60 * 1000; // 2 hours

interface LockoutRecord {
  failedCount: number;
  lastAttemptAt: number;
  lockedUntil: number | null;
}

type LockoutMap = Record<string, LockoutRecord>;

const DATA_DIR = path.join(process.cwd(), '.data');
const LOCKOUT_FILE = path.join(DATA_DIR, 'login-lockouts.json');

const globalForLockout = globalThis as unknown as {
  _loginLockoutCache?: LockoutMap;
};

export function extractClientIp(req: NextRequest): string {
  const cfIp = req.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = req.headers.get('x-real-ip');
  if (realIp && realIp.trim()) return realIp.trim();

  return '127.0.0.1';
}

function loadLockouts(): LockoutMap {
  if (globalForLockout._loginLockoutCache) {
    return globalForLockout._loginLockoutCache;
  }
  try {
    if (fs.existsSync(LOCKOUT_FILE)) {
      const raw = fs.readFileSync(LOCKOUT_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        globalForLockout._loginLockoutCache = parsed as LockoutMap;
        return globalForLockout._loginLockoutCache;
      }
    }
  } catch (err) {
    console.warn('[login-lockout] Could not read lockout store:', err);
  }
  globalForLockout._loginLockoutCache = {};
  return globalForLockout._loginLockoutCache;
}

function saveLockouts(store: LockoutMap): void {
  globalForLockout._loginLockoutCache = store;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    // Prune stale entries older than 6 hours without active lock
    const now = Date.now();
    for (const key of Object.keys(store)) {
      const rec = store[key];
      const lockExpired = !rec.lockedUntil || rec.lockedUntil < now;
      if (lockExpired && now - rec.lastAttemptAt > 6 * 60 * 60 * 1000) {
        delete store[key];
      }
    }
    fs.writeFileSync(LOCKOUT_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[login-lockout] Could not persist lockout store:', err);
  }
}

export function formatLockoutRemaining(remainingMs: number): string {
  const totalSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.ceil((totalSeconds % 3600) / 60);
  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours} hour${hours > 1 ? 's' : ''}`;
  }
  return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
}

export function checkLoginIpLockout(
  req: NextRequest,
  scope: 'admin' | 'admin_adult' | 'user' = 'user'
): {
  blocked: boolean;
  ip: string;
  remainingMs: number;
  retryAfterSeconds: number;
  failedCount: number;
  message?: string;
} {
  const ip = extractClientIp(req);
  const key = `${scope}:${ip}`;
  const store = loadLockouts();
  const record = store[key];
  const now = Date.now();

  if (!record) {
    return { blocked: false, ip, remainingMs: 0, retryAfterSeconds: 0, failedCount: 0 };
  }

  if (record.lockedUntil && record.lockedUntil > now) {
    const remainingMs = record.lockedUntil - now;
    const retryAfterSeconds = Math.ceil(remainingMs / 1000);
    return {
      blocked: true,
      ip,
      remainingMs,
      retryAfterSeconds,
      failedCount: record.failedCount,
      message: `Your IP address has been temporarily blocked for 2 hours due to multiple failed password attempts. Please try again in ${formatLockoutRemaining(remainingMs)}.`,
    };
  }

  // Lockout expired — reset cleanly
  if (record.lockedUntil && record.lockedUntil <= now) {
    delete store[key];
    saveLockouts(store);
    return { blocked: false, ip, remainingMs: 0, retryAfterSeconds: 0, failedCount: 0 };
  }

  // Reset attempt counter if last failure was more than 2 hours ago
  if (now - record.lastAttemptAt > LOCKOUT_DURATION_MS) {
    delete store[key];
    saveLockouts(store);
    return { blocked: false, ip, remainingMs: 0, retryAfterSeconds: 0, failedCount: 0 };
  }

  return {
    blocked: false,
    ip,
    remainingMs: 0,
    retryAfterSeconds: 0,
    failedCount: record.failedCount,
  };
}

/**
 * Records a failed password attempt for the caller IP.
 * After more than 3 wrong password attempts (i.e. on the 4th consecutive failure),
 * blocks the IP address for 2 hours.
 */
export function recordFailedPasswordAttempt(
  req: NextRequest,
  scope: 'admin' | 'admin_adult' | 'user' = 'user'
): {
  blocked: boolean;
  failedCount: number;
  attemptsRemainingBeforeBlock: number;
  retryAfterSeconds: number;
  message?: string;
} {
  const ip = extractClientIp(req);
  const key = `${scope}:${ip}`;
  const store = loadLockouts();
  const now = Date.now();

  const existing = store[key];
  let nextCount = 1;
  if (existing && now - existing.lastAttemptAt <= LOCKOUT_DURATION_MS && (!existing.lockedUntil || existing.lockedUntil > now)) {
    nextCount = existing.failedCount + 1;
  }

  // Block IP for 2 hours when someone tries fake passwords MORE than 3 times (> 3 attempts)
  const shouldLock = nextCount > MAX_FAILED_PASSWORD_ATTEMPTS;
  const lockedUntil = shouldLock ? now + LOCKOUT_DURATION_MS : null;

  store[key] = {
    failedCount: nextCount,
    lastAttemptAt: now,
    lockedUntil,
  };
  saveLockouts(store);

  if (shouldLock) {
    const retryAfterSeconds = Math.ceil(LOCKOUT_DURATION_MS / 1000);
    return {
      blocked: true,
      failedCount: nextCount,
      attemptsRemainingBeforeBlock: 0,
      retryAfterSeconds,
      message: `Too many wrong password attempts (${nextCount}). Your IP address has been blocked for 2 hours.`,
    };
  }

  const remainingBeforeLock = Math.max(0, MAX_FAILED_PASSWORD_ATTEMPTS + 1 - nextCount);
  return {
    blocked: false,
    failedCount: nextCount,
    attemptsRemainingBeforeBlock: remainingBeforeLock,
    retryAfterSeconds: 0,
  };
}

export function clearLoginIpLockout(req: NextRequest, scope: 'admin' | 'admin_adult' | 'user' = 'user'): void {
  const ip = extractClientIp(req);
  const key = `${scope}:${ip}`;
  const store = loadLockouts();
  if (store[key]) {
    delete store[key];
    saveLockouts(store);
  }
}
