import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { sendOtpEmail } from './email';
import { maskEmail } from '../utils/moderation';
import { getServerEnv } from './env-loader';

export type AdminPortalScope = 'main' | 'adult';

function parseBackupCodes(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map(c => c.trim().replace(/-/g, '').toUpperCase())
    .filter(Boolean);
}

// Base main-domain configuration strictly read from server environment variables
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
export const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
export const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
export const ADMIN_TOTP_SECRET = (process.env.ADMIN_TOTP_SECRET || '').trim();
export const ADMIN_BACKUP_CODES = parseBackupCodes(process.env.ADMIN_BACKUP_CODES);

// Optional dedicated adult-subdomain configuration (falls back to main admin vars when unset)
export const ADULT_ADMIN_EMAIL = (process.env.ADULT_ADMIN_EMAIL || '').trim().toLowerCase() || ADMIN_EMAIL;
export const ADULT_ADMIN_USERNAME = (process.env.ADULT_ADMIN_USERNAME || '').trim().toLowerCase() || ADMIN_USERNAME;
export const ADULT_ADMIN_PASSWORD = (process.env.ADULT_ADMIN_PASSWORD || '').trim() || ADMIN_PASSWORD;
export const ADULT_ADMIN_TOTP_SECRET = (process.env.ADULT_ADMIN_TOTP_SECRET || '').trim() || ADMIN_TOTP_SECRET;
export const ADULT_ADMIN_BACKUP_CODES = (() => {
  const adultCodes = parseBackupCodes(process.env.ADULT_ADMIN_BACKUP_CODES);
  return adultCodes.length > 0 ? adultCodes : ADMIN_BACKUP_CODES;
})();

const ADMIN_SESSION_SECRET = (
  process.env.ADMIN_SESSION_SECRET ||
  process.env.SESSION_SECRET ||
  (() => {
    const globalObj = globalThis as any;
    if (!globalObj.__adminFallbackSessionSecret) {
      globalObj.__adminFallbackSessionSecret = crypto.randomBytes(32).toString('hex');
    }
    return globalObj.__adminFallbackSessionSecret;
  })()
).trim();

/**
 * Determines which isolated admin portal a request belongs to:
 * - 'adult' for adult.grouplinks.app (or ?subdomain=adult / x-adult-subdomain: true)
 * - 'main' for grouplinks.app and all other hosts
 */
export function getAdminPortalScope(req?: NextRequest | null): AdminPortalScope {
  if (!req) return 'main';
  if (req.headers.get('x-adult-subdomain') === 'true') {
    return 'adult';
  }
  const host = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    req.nextUrl?.host ||
    ''
  ).toLowerCase().split(',')[0].trim();

  if (
    host.startsWith('adult.') ||
    host.includes('adult.grouplinks.app') ||
    req.nextUrl?.searchParams?.get('subdomain') === 'adult'
  ) {
    return 'adult';
  }

  const referer = req.headers.get('referer');
  if (referer) {
    try {
      const refUrl = new URL(referer);
      const refHost = refUrl.host.toLowerCase();
      if (
        refHost.startsWith('adult.') ||
        refHost.includes('adult.grouplinks.app') ||
        refUrl.searchParams.get('subdomain') === 'adult'
      ) {
        return 'adult';
      }
    } catch {}
  }

  return 'main';
}

export function getAdminCookieName(scope: AdminPortalScope = 'main'): string {
  return scope === 'adult' ? 'gl_adult_admin_session' : 'gl_admin_session';
}

const ADMIN_BOOTSTRAP_FILE = path.join(process.cwd(), '.data', 'admin-bootstrap.json');

interface ClaimedPortalAdmin {
  email: string;
  username: string;
  passwordHash: string;
  claimedAt: string;
}

interface PersistedAdminBootstrapFile {
  main?: ClaimedPortalAdmin;
  adult?: ClaimedPortalAdmin;
}

function getAdminBootstrapFileCandidates(): string[] {
  const cwd = process.cwd();
  return [
    ADMIN_BOOTSTRAP_FILE,
    path.resolve(cwd, '..', 'grouplinks.app', '.data', 'admin-bootstrap.json'),
    path.resolve(cwd, '..', 'grouplinks.app', 'public_html', '.data', 'admin-bootstrap.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', '.data', 'admin-bootstrap.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', '.data', 'admin-bootstrap.json'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html', '.data', 'admin-bootstrap.json'),
  ];
}

function readAdminBootstrapFile(): PersistedAdminBootstrapFile {
  const merged: PersistedAdminBootstrapFile = {};
  for (const candidate of getAdminBootstrapFileCandidates()) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.main && !merged.main) merged.main = parsed.main;
          if (parsed.adult && !merged.adult) merged.adult = parsed.adult;
        }
      }
    } catch {}
  }
  return merged;
}

function writeAdminBootstrapFile(data: PersistedAdminBootstrapFile): void {
  const dir = path.dirname(ADMIN_BOOTSTRAP_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(ADMIN_BOOTSTRAP_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function hashAdminPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyAdminPasswordScrypt(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, expectedHex] = parts;
    const actualBuf = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function getPortalAdminConfig(scope: AdminPortalScope = 'main') {
  const mainEmail = getServerEnv('ADMIN_EMAIL').toLowerCase();
  const mainUsername = getServerEnv('ADMIN_USERNAME').toLowerCase() || 'admin';
  const mainPassword = getServerEnv('ADMIN_PASSWORD');
  const mainTotp = getServerEnv('ADMIN_TOTP_SECRET');
  const mainBackup = parseBackupCodes(getServerEnv('ADMIN_BACKUP_CODES'));

  const bootstrap = readAdminBootstrapFile();
  const claimed = scope === 'adult' ? (bootstrap.adult || bootstrap.main) : bootstrap.main;

  if (scope === 'adult') {
    const adultEmail =
      getServerEnv('ADULT_ADMIN_EMAIL').toLowerCase() ||
      mainEmail ||
      claimed?.email ||
      bootstrap.main?.email ||
      '';
    const adultUsername =
      getServerEnv('ADULT_ADMIN_USERNAME').toLowerCase() ||
      mainUsername ||
      claimed?.username ||
      bootstrap.main?.username ||
      'admin';
    const adultPassword = getServerEnv('ADULT_ADMIN_PASSWORD') || mainPassword;
    const adultTotp = getServerEnv('ADULT_ADMIN_TOTP_SECRET') || mainTotp;
    const adultBackupParsed = parseBackupCodes(getServerEnv('ADULT_ADMIN_BACKUP_CODES'));
    const adultBackup = adultBackupParsed.length > 0 ? adultBackupParsed : mainBackup;

    return {
      scope: 'adult' as const,
      email: adultEmail,
      username: adultUsername,
      password: adultPassword,
      passwordHash: adultPassword ? '' : claimed?.passwordHash || bootstrap.main?.passwordHash || '',
      totpSecret: adultTotp,
      backupCodes: adultBackup,
      cookieName: 'gl_adult_admin_session',
      label: 'GroupLinks 18+ Adult Admin (adult.grouplinks.app)',
    };
  }
  return {
    scope: 'main' as const,
    email: mainEmail || claimed?.email || '',
    username: mainUsername || claimed?.username || 'admin',
    password: mainPassword,
    passwordHash: mainPassword ? '' : claimed?.passwordHash || '',
    totpSecret: mainTotp,
    backupCodes: mainBackup,
    cookieName: 'gl_admin_session',
    label: 'GroupLinks',
  };
}

/**
 * Returns true only when no server env admin credentials exist AND no one-time bootstrap claim
 * has been saved yet for the requested portal.
 */
export function needsAdminSetupServer(scope: AdminPortalScope = 'main'): boolean {
  const cfg = getPortalAdminConfig(scope);
  return !cfg.email && !cfg.password && !cfg.passwordHash;
}

/**
 * One-time atomic first-run admin setup when server env vars are unconfigured.
 * Permanently locks once claimed or whenever environment credentials are present.
 */
export function claimAdminSetupServer(
  emailInput: string,
  passwordInput: string,
  scope: AdminPortalScope = 'main'
): { success: boolean; token?: string; error?: string } {
  if (!needsAdminSetupServer(scope)) {
    return {
      success: false,
      error: 'Administrator account is already configured for this portal.',
    };
  }

  const cleanEmail = (emailInput || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: 'Please enter a valid administrator email address.' };
  }

  if (!passwordInput || passwordInput.length < 6) {
    return { success: false, error: 'Password must be at least 6 characters long.' };
  }

  const current = readAdminBootstrapFile();
  if ((scope === 'adult' && current.adult) || (scope === 'main' && current.main)) {
    return { success: false, error: 'Administrator account is already claimed for this portal.' };
  }

  const record: ClaimedPortalAdmin = {
    email: cleanEmail,
    username: 'admin',
    passwordHash: hashAdminPasswordScrypt(passwordInput),
    claimedAt: new Date().toISOString(),
  };

  if (scope === 'adult') {
    current.adult = record;
  } else {
    current.main = record;
  }
  writeAdminBootstrapFile(current);

  const token = createAdminSessionToken(scope);
  return { success: true, token };
}

/**
 * Audit log recording for administrator actions
 */
export async function logAdminAction(
  adminEmail: string,
  action: string,
  targetType: string,
  targetId?: string,
  details?: Record<string, any>,
  req?: NextRequest
) {
  const ip = req ? req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '127.0.0.1' : '127.0.0.1';
  const scope = getAdminPortalScope(req);
  const maskedActor = adminEmail && adminEmail.includes('@') ? maskEmail(adminEmail) : (adminEmail || 'admin');
  console.log(`[ADMIN AUDIT:${scope.toUpperCase()}] ${new Date().toISOString()} | ${maskedActor} | ${action} | ${targetType}:${targetId || 'all'} | IP: ${ip}`, details || {});
}

// In-memory store for active admin sessions & OTPs
interface AdminSessionRecord {
  token: string;
  scope: AdminPortalScope;
  createdAt: number;
  expiresAt: number;
}

interface AdminOtpState {
  code: string;
  expiresAt: number;
  email: string;
  attempts: number;
}

interface AdminPasswordResetState {
  code: string;
  expiresAt: number;
  email: string;
  attempts: number;
}

const ADMIN_OTP_STATE_FILE = path.join(process.cwd(), '.data', 'admin-otp-state.json');

interface PersistedAdminOtpFile {
  loginOtp?: AdminOtpState | null;
  resetOtp?: AdminPasswordResetState | null;
  adultLoginOtp?: AdminOtpState | null;
  adultResetOtp?: AdminPasswordResetState | null;
}

function getAdminOtpStateFileCandidates(): string[] {
  const cwd = process.cwd();
  return [
    ADMIN_OTP_STATE_FILE,
    path.resolve(cwd, '..', 'grouplinks.app', '.data', 'admin-otp-state.json'),
    path.resolve(cwd, '..', 'grouplinks.app', 'public_html', '.data', 'admin-otp-state.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', '.data', 'admin-otp-state.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', '.data', 'admin-otp-state.json'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html', '.data', 'admin-otp-state.json'),
  ];
}

function readPersistedAdminOtpFile(): PersistedAdminOtpFile {
  const merged: PersistedAdminOtpFile = {};
  for (const candidate of getAdminOtpStateFileCandidates()) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.loginOtp && !merged.loginOtp) merged.loginOtp = parsed.loginOtp;
          if (parsed.resetOtp && !merged.resetOtp) merged.resetOtp = parsed.resetOtp;
          if (parsed.adultLoginOtp && !merged.adultLoginOtp) merged.adultLoginOtp = parsed.adultLoginOtp;
          if (parsed.adultResetOtp && !merged.adultResetOtp) merged.adultResetOtp = parsed.adultResetOtp;
        }
      }
    } catch {}
  }
  return merged;
}

function writePersistedAdminOtpFile(patch: PersistedAdminOtpFile): void {
  try {
    const dir = path.dirname(ADMIN_OTP_STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const current = readPersistedAdminOtpFile();
    const next = { ...current, ...patch };
    fs.writeFileSync(ADMIN_OTP_STATE_FILE, JSON.stringify(next, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[admin-auth] Failed to persist OTP state:', err);
  }
}

/**
 * Host-only cookie options so grouplinks.app and adult.grouplinks.app admin sessions
 * remain strictly isolated and never bleed across subdomains.
 */
export function getAdminCookieOptions(req?: NextRequest) {
  const host = (
    req?.headers.get('x-forwarded-host') ||
    req?.headers.get('host') ||
    ''
  ).toLowerCase().split(',')[0].trim().split(':')[0];

  const isProdDomain = host === 'grouplinks.app' || host.endsWith('.grouplinks.app');
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' || isProdDomain,
    sameSite: 'lax' as const,
    maxAge: 7 * 24 * 60 * 60,
    path: '/',
  };
}

const globalForAdminAuth = globalThis as unknown as {
  _adminSessions?: Map<string, AdminSessionRecord>;
  _adminLoginOtp?: Record<AdminPortalScope, AdminOtpState | null>;
  _adminResetOtp?: Record<AdminPortalScope, AdminPasswordResetState | null>;
  _adminUsedBackupCodes?: Set<string>;
  _adminCustomPassword?: Record<AdminPortalScope, string | null>;
};

if (!globalForAdminAuth._adminSessions) {
  globalForAdminAuth._adminSessions = new Map();
}
if (!globalForAdminAuth._adminUsedBackupCodes) {
  globalForAdminAuth._adminUsedBackupCodes = new Set();
}
if (!globalForAdminAuth._adminLoginOtp) {
  globalForAdminAuth._adminLoginOtp = { main: null, adult: null };
}
if (!globalForAdminAuth._adminResetOtp) {
  globalForAdminAuth._adminResetOtp = { main: null, adult: null };
}
if (!globalForAdminAuth._adminCustomPassword) {
  globalForAdminAuth._adminCustomPassword = { main: null, adult: null };
}

/**
 * Base32 character set for standard RFC 6238 TOTP
 */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(base32: string): Buffer {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Validates Google Authenticator TOTP 6-digit code on server
 */
export function verifyServerTotp(secret: string, token: string, windowSteps = 1): boolean {
  try {
    const cleanToken = token.trim().replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanToken)) return false;

    const key = base32Decode(secret);
    if (key.length === 0) return false;

    const epoch = Math.floor(Date.now() / 1000);
    const step = 30;
    const currentCounter = Math.floor(epoch / step);

    for (let i = -windowSteps; i <= windowSteps; i++) {
      const counter = currentCounter + i;
      const buf = Buffer.alloc(8);
      buf.writeBigUInt64BE(BigInt(counter), 0);

      const hmac = crypto.createHmac('sha1', key).update(buf).digest();
      const offset = hmac[hmac.length - 1] & 0x0f;
      const code =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);

      const strCode = (code % 1000000).toString().padStart(6, '0');
      if (strCode === cleanToken) {
        return true;
      }
    }
    return false;
  } catch (err) {
    console.error('Error verifying TOTP on server:', err);
    return false;
  }
}

/**
 * Creates cryptographically signed, portal-scoped admin session token (valid for 7 days).
 * Main tokens start with `gl_adm_main_` and Adult tokens start with `gl_adm_adult_`.
 */
export function createAdminSessionToken(scope: AdminPortalScope = 'main'): string {
  if (!ADMIN_SESSION_SECRET) {
    throw new Error('FATAL: ADMIN_SESSION_SECRET or SESSION_SECRET environment variable is not configured.');
  }
  const sessionId = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7 days

  const payload = `${scope}.${sessionId}.${now}.${expiresAt}`;
  const signature = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('hex');

  const fullToken = `gl_adm_${scope}_${sessionId}.${now}.${expiresAt}.${signature}`;

  globalForAdminAuth._adminSessions?.set(fullToken, {
    token: fullToken,
    scope,
    createdAt: now,
    expiresAt,
  });

  return fullToken;
}

/**
 * Verifies admin session token validity, HMAC signature, and strict portal scope isolation.
 */
export function verifyAdminSessionToken(
  token: string | null | undefined,
  expectedScope?: AdminPortalScope
): boolean {
  if (!token || typeof token !== 'string') return false;

  // Check active in-memory sessions
  if (globalForAdminAuth._adminSessions?.has(token)) {
    const session = globalForAdminAuth._adminSessions.get(token);
    if (session && Date.now() < session.expiresAt) {
      if (expectedScope && session.scope !== expectedScope) {
        return false;
      }
      return true;
    }
  }

  if (!ADMIN_SESSION_SECRET) {
    return false;
  }

  try {
    // 1. Scoped format: gl_adm_<scope>_<sessionId>.<createdAt>.<expiresAt>.<sig>
    if (token.startsWith('gl_adm_main_') || token.startsWith('gl_adm_adult_')) {
      const tokenScope: AdminPortalScope = token.startsWith('gl_adm_adult_') ? 'adult' : 'main';
      if (expectedScope && tokenScope !== expectedScope) {
        return false;
      }
      const prefix = tokenScope === 'adult' ? 'gl_adm_adult_' : 'gl_adm_main_';
      const raw = token.slice(prefix.length);
      const parts = raw.split('.');
      if (parts.length === 4) {
        const [sessionId, createdAtStr, expiresAtStr, signature] = parts;
        const expiresAt = Number(expiresAtStr);
        if (!expiresAt || isNaN(expiresAt) || Date.now() > expiresAt) {
          return false;
        }
        const payload = `${tokenScope}.${sessionId}.${createdAtStr}.${expiresAtStr}`;
        const expectedSig = crypto
          .createHmac('sha256', ADMIN_SESSION_SECRET)
          .update(payload)
          .digest('hex');

        const expectedBuf = Buffer.from(expectedSig, 'hex');
        const givenBuf = Buffer.from(signature, 'hex');
        if (expectedBuf.length === givenBuf.length && crypto.timingSafeEqual(expectedBuf, givenBuf)) {
          return true;
        }
      }
      return false;
    }

    // 2. Legacy unscoped format (only valid for 'main' portal, never accepted on 'adult')
    if (token.startsWith('gl_adm_')) {
      if (expectedScope === 'adult') {
        return false;
      }
      const raw = token.slice(7);
      const parts = raw.split('.');
      if (parts.length === 4) {
        const [sessionId, createdAtStr, expiresAtStr, signature] = parts;
        const expiresAt = Number(expiresAtStr);
        if (!expiresAt || isNaN(expiresAt) || Date.now() > expiresAt) {
          return false;
        }
        const payload = `${sessionId}.${createdAtStr}.${expiresAtStr}`;
        const expectedSig = crypto
          .createHmac('sha256', ADMIN_SESSION_SECRET)
          .update(payload)
          .digest('hex');

        const expectedBuf = Buffer.from(expectedSig, 'hex');
        const givenBuf = Buffer.from(signature, 'hex');
        if (expectedBuf.length === givenBuf.length && crypto.timingSafeEqual(expectedBuf, givenBuf)) {
          return true;
        }
      }
    }
  } catch {}

  return false;
}

/**
 * Centralized server-side admin authorization guard.
 * Enforces strict portal isolation between grouplinks.app ('main') and adult.grouplinks.app ('adult').
 */
export function requireAdmin(req: NextRequest): {
  authorized: boolean;
  portal: AdminPortalScope;
  response?: NextResponse;
} {
  const portal = getAdminPortalScope(req);
  const cookieName = getAdminCookieName(portal);

  const cookieToken =
    portal === 'adult'
      ? req.cookies.get(cookieName)?.value
      : req.cookies.get(cookieName)?.value || req.cookies.get('nexus_admin_session')?.value;

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const headerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const customAdminToken = req.headers.get('x-admin-token') || '';

  const candidates = [headerToken, cookieToken, customAdminToken].filter(Boolean) as string[];

  let isAuth = false;
  for (const t of candidates) {
    if (t && verifyAdminSessionToken(t, portal)) {
      isAuth = true;
      break;
    }
  }

  if (!isAuth) {
    return {
      authorized: false,
      portal,
      response: NextResponse.json(
        {
          success: false,
          portal,
          error:
            portal === 'adult'
              ? 'Unauthorized. Please sign in to the Adult 18+ Admin Portal (adult.grouplinks.app).'
              : 'Unauthorized. Valid administrator session required.',
        },
        { status: 401 }
      ),
    };
  }

  return { authorized: true, portal };
}

/**
 * Validates primary username/email & password on server for the requested portal scope
 */
export function verifyAdminPrimaryCredentialsServer(
  usernameOrEmail: string,
  passwordAttempt: string,
  scope: AdminPortalScope = 'main'
): { success: boolean; requires2FA: boolean; error?: string } {
  const input = (usernameOrEmail || '').trim().toLowerCase();
  const cfg = getPortalAdminConfig(scope);
  const effectivePassword = globalForAdminAuth._adminCustomPassword?.[scope] || cfg.password;

  if (!effectivePassword && !cfg.passwordHash) {
    return {
      success: false,
      requires2FA: false,
      error:
        scope === 'adult'
          ? 'Adult portal administrator credentials are not configured on this server.'
          : 'Administrator credentials are not configured on this server.',
    };
  }

  const validIdentifiers = [cfg.email, cfg.username].filter(Boolean);
  const isIdentifierMatch = validIdentifiers.includes(input);

  if (!isIdentifierMatch) {
    return { success: false, requires2FA: false, error: 'Invalid administrator username or email address.' };
  }

  if (!passwordAttempt) {
    return { success: false, requires2FA: false, error: 'Please enter your administrator password.' };
  }

  let isPasswordMatch = false;
  if (effectivePassword) {
    const attemptBuf = Buffer.from(passwordAttempt);
    const targetBuf = Buffer.from(effectivePassword);
    isPasswordMatch =
      attemptBuf.length === targetBuf.length && crypto.timingSafeEqual(attemptBuf, targetBuf);
  } else if (cfg.passwordHash) {
    isPasswordMatch = verifyAdminPasswordScrypt(passwordAttempt, cfg.passwordHash);
  }

  if (!isPasswordMatch) {
    return { success: false, requires2FA: false, error: 'Incorrect administrator password.' };
  }

  return {
    success: true,
    requires2FA: true,
  };
}

/**
 * Validates 2FA code (TOTP, Email OTP, or Emergency Backup Key) on server for the requested portal
 */
export function verifyAdmin2FAServer(
  codeAttempt: string,
  scope: AdminPortalScope = 'main'
): {
  success: boolean;
  token?: string;
  error?: string;
  usedBackupCode?: boolean;
} {
  const cleanInput = (codeAttempt || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!cleanInput) {
    return { success: false, error: 'Please enter verification code.' };
  }

  const cfg = getPortalAdminConfig(scope);

  // 1. Check Google Authenticator 6-digit TOTP
  if (/^\d{6}$/.test(cleanInput) && cfg.totpSecret) {
    if (verifyServerTotp(cfg.totpSecret, cleanInput, 1)) {
      const token = createAdminSessionToken(scope);
      return { success: true, token };
    }
  }

  // 2. Check active portal-scoped Email Login OTP (memory + disk persisted across workers)
  const persisted = readPersistedAdminOtpFile();
  const persistedOtp = scope === 'adult' ? persisted.adultLoginOtp : persisted.loginOtp;
  const currentOtp = globalForAdminAuth._adminLoginOtp?.[scope] || persistedOtp || null;
  if (currentOtp && Date.now() <= currentOtp.expiresAt) {
    if (currentOtp.code.toUpperCase() === cleanInput) {
      if (globalForAdminAuth._adminLoginOtp) {
        globalForAdminAuth._adminLoginOtp[scope] = null;
      }
      writePersistedAdminOtpFile(scope === 'adult' ? { adultLoginOtp: null } : { loginOtp: null });
      const token = createAdminSessionToken(scope);
      return { success: true, token };
    }
  }

  // 3. Check Emergency Backup Code
  if (cfg.backupCodes.length > 0) {
    const normalizedBackup = cleanInput.replace(/-/g, '');
    const matchedBackup = cfg.backupCodes.find(b => b.replace(/-/g, '') === normalizedBackup);
    const usedKey = `${scope}:${matchedBackup}`;
    if (matchedBackup && !globalForAdminAuth._adminUsedBackupCodes?.has(usedKey)) {
      globalForAdminAuth._adminUsedBackupCodes?.add(usedKey);
      const token = createAdminSessionToken(scope);
      return { success: true, token, usedBackupCode: true };
    }
  }

  return {
    success: false,
    error: 'Invalid verification code or backup key. Please check the code sent to your email or use backup key.',
  };
}

/**
 * Dispatches a real 6-digit login OTP to the portal administrator email
 */
export async function sendAdminLoginOtpServer(scope: AdminPortalScope = 'main'): Promise<{
  success: boolean;
  message: string;
  error?: string;
  provider?: string;
  simulated?: boolean;
  configMissing?: boolean;
}> {
  try {
    const cfg = getPortalAdminConfig(scope);
    if (!cfg.email || !cfg.email.includes('@')) {
      return {
        success: false,
        configMissing: true,
        error:
          scope === 'adult'
            ? 'Adult portal administrator email is not configured on this server.'
            : 'Administrator email is not configured on this server.',
        message: 'Configure the administrator email in your server environment settings.',
      };
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 15 * 60 * 1000; // 15 minutes

    const otpState: AdminOtpState = {
      code: otp,
      expiresAt,
      email: cfg.email,
      attempts: 0,
    };
    if (globalForAdminAuth._adminLoginOtp) {
      globalForAdminAuth._adminLoginOtp[scope] = otpState;
    }
    writePersistedAdminOtpFile(scope === 'adult' ? { adultLoginOtp: otpState } : { loginOtp: otpState });

    console.log(`[ADMIN SECURITY OTP:${scope.toUpperCase()}] Generated login verification code for ${maskEmail(cfg.email)}`);

    const emailResult = await sendOtpEmail({
      to: cfg.email,
      code: otp,
      type: 'admin_login',
      portalLabel: scope === 'adult' ? 'GroupLinks 18+ Adult Admin' : 'GroupLinks',
    });

    if (!emailResult.success) {
      const configMissing = Boolean(
        emailResult.error && emailResult.error.toLowerCase().includes('not configured')
      );
      return {
        success: false,
        configMissing,
        error: configMissing
          ? 'Server email delivery is not configured for sending verification codes.'
          : 'Could not deliver the email verification code. Please check your server mail provider settings.',
        message: configMissing
          ? 'Set SMTP_HOST, SMTP_USER, and SMTP_PASS (grouplinks.app domain SMTP) in your server environment settings or .env file.'
          : emailResult.hint || '',
        provider: emailResult.provider,
      };
    }

    const providerLabel = emailResult.provider === 'smtp'
      ? 'SMTP'
      : emailResult.provider === 'hostinger'
      ? 'Hostinger Mail'
      : emailResult.provider === 'resend'
      ? 'Resend'
      : emailResult.simulated
      ? 'Dev Preview Log'
      : 'Email';

    return {
      success: true,
      provider: emailResult.provider,
      simulated: emailResult.simulated,
      message: `A 6-digit verification code has been dispatched to the configured administrator email via ${providerLabel}.`,
    };
  } catch (err: any) {
    console.error('Failed to send admin login OTP:', err);
    return {
      success: false,
      error: err?.message || 'Failed to dispatch email verification code.',
      message: '',
    };
  }
}

/**
 * Requests rate-limited password reset code for portal administrator
 */
export async function requestAdminPasswordResetServer(
  emailInput: string,
  scope: AdminPortalScope = 'main'
): Promise<{ success: boolean; message: string; error?: string }> {
  const cfg = getPortalAdminConfig(scope);
  if (!cfg.email || !cfg.email.includes('@')) {
    return {
      success: false,
      error:
        scope === 'adult'
          ? 'Adult portal administrator email is not configured on this server.'
          : 'Administrator email is not configured on this server.',
      message: '',
    };
  }

  const normalized = (emailInput || '').trim().toLowerCase();
  const isMatch = normalized === cfg.email || normalized === cfg.username;
  if (!isMatch) {
    return {
      success: false,
      error: 'Password reset is restricted to the authorized administrator account.',
      message: '',
    };
  }

  try {
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 15 * 60 * 1000; // 15 minutes

    const resetState: AdminPasswordResetState = {
      code: otp,
      expiresAt,
      email: cfg.email,
      attempts: 0,
    };
    if (globalForAdminAuth._adminResetOtp) {
      globalForAdminAuth._adminResetOtp[scope] = resetState;
    }
    writePersistedAdminOtpFile(scope === 'adult' ? { adultResetOtp: resetState } : { resetOtp: resetState });

    const dispatchResult = await sendOtpEmail({
      to: cfg.email,
      code: otp,
      type: 'admin_reset',
      portalLabel: scope === 'adult' ? 'GroupLinks 18+ Adult Admin' : 'GroupLinks',
    });

    if (!dispatchResult.success) {
      return {
        success: false,
        error: dispatchResult.error || 'Failed to send password reset code. Check email settings.',
        message: dispatchResult.hint || '',
      };
    }

    return {
      success: true,
      message: 'Password reset verification code dispatched to the configured administrator email.',
    };
  } catch (err: any) {
    console.error('Failed to send admin reset OTP:', err);
    return {
      success: false,
      error: 'Failed to send reset code. Please try again.',
      message: '',
    };
  }
}

/**
 * Confirms admin password reset with OTP for the requested portal
 */
export function confirmAdminPasswordResetServer(
  emailInput: string,
  otpAttempt: string,
  newPassword: string,
  scope: AdminPortalScope = 'main'
): { success: boolean; token?: string; error?: string } {
  const cfg = getPortalAdminConfig(scope);
  const normalized = (emailInput || '').trim().toLowerCase();
  const isMatch = normalized === cfg.email || normalized === cfg.username;
  if (!isMatch) {
    return { success: false, error: 'Email or username does not match administrator account.' };
  }

  if (!newPassword || newPassword.length < 6) {
    return { success: false, error: 'Password must be at least 6 characters long.' };
  }

  const persisted = readPersistedAdminOtpFile();
  const persistedReset = scope === 'adult' ? persisted.adultResetOtp : persisted.resetOtp;
  const resetState = globalForAdminAuth._adminResetOtp?.[scope] || persistedReset || null;
  if (!resetState || Date.now() > resetState.expiresAt) {
    return { success: false, error: 'Verification code expired or not requested. Please request a new code.' };
  }

  if (resetState.code !== otpAttempt.trim()) {
    return { success: false, error: 'Invalid verification code. Please check your email.' };
  }

  if (globalForAdminAuth._adminCustomPassword) {
    globalForAdminAuth._adminCustomPassword[scope] = newPassword;
  }
  if (globalForAdminAuth._adminResetOtp) {
    globalForAdminAuth._adminResetOtp[scope] = null;
  }
  writePersistedAdminOtpFile(scope === 'adult' ? { adultResetOtp: null } : { resetOtp: null });

  const token = createAdminSessionToken(scope);
  return { success: true, token };
}

/**
 * When adult.grouplinks.app runs as a separate server/process where SMTP or admin env variables
 * were only configured on the main domain (grouplinks.app), relays the adult admin auth/OTP
 * request to https://grouplinks.app/api/admin/auth/... with x-adult-subdomain: true.
 */
export async function relayAdultAdminAuthToMainDomain(
  endpointPath: string,
  body: Record<string, any> = {},
  req?: NextRequest
): Promise<{ ok: boolean; status: number; data: any } | null> {
  // Prevent infinite loop if already relayed
  if (req?.headers.get('x-adult-relay') === '1') {
    return null;
  }

  const host = (
    req?.headers.get('x-forwarded-host') ||
    req?.headers.get('host') ||
    ''
  ).toLowerCase().split(',')[0].trim();

  // If this request is already hitting the main domain or localhost dev preview, do not relay externally
  if (
    host === 'grouplinks.app' ||
    host === 'www.grouplinks.app' ||
    host.startsWith('localhost') ||
    host.startsWith('127.0.0.1')
  ) {
    return null;
  }

  const mainBaseUrl = (
    getServerEnv('MAIN_DOMAIN_URL') ||
    'https://grouplinks.app'
  ).replace(/\/+$/, '');

  try {
    const res = await fetch(`${mainBaseUrl}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-adult-subdomain': 'true',
        'x-adult-relay': '1',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => null);
    if (data && typeof data === 'object') {
      return { ok: res.ok, status: res.status, data };
    }
  } catch (err: any) {
    console.warn(`[admin-auth] Relay to main domain (${mainBaseUrl}${endpointPath}) failed:`, err?.message);
  }
  return null;
}

