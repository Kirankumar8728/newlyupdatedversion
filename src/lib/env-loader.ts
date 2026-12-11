import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

let cachedDotEnv: { mtimeMs: number; values: Record<string, string> } | null = null;

const SHARED_ENV_KEYS = [
  'CDN_PUBLIC_DOMAIN',
  'NEXT_PUBLIC_CDN_DOMAIN',
  'CDN_STORAGE_DIR',
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_PASS',
  'DB_NAME',
  'DB_DATABASE',
  'MYSQL_HOST',
  'MYSQL_PORT',
  'MYSQL_USER',
  'MYSQL_PASSWORD',
  'MYSQL_ROOT_PASSWORD',
  'MYSQL_DATABASE',
  'MYSQL_DB',
  'DATABASE_URL',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_USERNAME',
  'SMTP_PASS',
  'SMTP_PASSWORD',
  'SMTP_FROM',
  'EMAIL_SERVER_HOST',
  'EMAIL_SERVER_PORT',
  'EMAIL_SERVER_USER',
  'EMAIL_SERVER_PASSWORD',
  'EMAIL_FROM',
  'HOSTINGER_FROM',
  'HOSTINGER_MAIL_API_TOKEN',
  'HOSTINGER_MAILBOX_ID',
  'RESEND_API_KEY',
  'RESEND_FROM',
  'SENDGRID_API_KEY',
  'ADMIN_EMAIL',
  'ADMIN_USERNAME',
  'ADMIN_PASSWORD',
  'ADMIN_TOTP_SECRET',
  'ADMIN_BACKUP_CODES',
  'ADULT_ADMIN_EMAIL',
  'ADULT_ADMIN_USERNAME',
  'ADULT_ADMIN_PASSWORD',
  'ADULT_ADMIN_TOTP_SECRET',
  'ADULT_ADMIN_BACKUP_CODES',
];

let hasSyncedSharedRuntimeEnv = false;

function getSharedRuntimeEnvPaths(cwd: string): string[] {
  return [
    path.join(cwd, '.data', 'shared-runtime-env.json'),
    path.resolve(cwd, '..', '.grouplinks-shared-env.json'),
    path.resolve(cwd, '..', '..', '.grouplinks-shared-env.json'),
    path.resolve(cwd, '..', 'grouplinks.app', '.data', 'shared-runtime-env.json'),
    path.resolve(cwd, '..', 'grouplinks.app', 'public_html', '.data', 'shared-runtime-env.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', '.data', 'shared-runtime-env.json'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', '.data', 'shared-runtime-env.json'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html', '.data', 'shared-runtime-env.json'),
  ];
}

function syncProcessEnvToSharedCache(cwd: string, dotEnvValues: Record<string, string>): void {
  if (hasSyncedSharedRuntimeEnv) return;
  hasSyncedSharedRuntimeEnv = true;

  const toSync: Record<string, string> = {};
  for (const k of SHARED_ENV_KEYS) {
    const val = (process.env[k] || dotEnvValues[k] || '').trim();
    if (val) {
      toSync[k] = val;
    }
  }

  // Only write if this instance actually has SMTP or Admin credentials configured
  if (!toSync.SMTP_USER && !toSync.SMTP_PASS && !toSync.ADMIN_EMAIL && !toSync.RESEND_API_KEY) {
    return;
  }

  const writeTargets = [
    path.join(cwd, '.data', 'shared-runtime-env.json'),
    path.resolve(cwd, '..', '.grouplinks-shared-env.json'),
    path.resolve(cwd, '..', '..', '.grouplinks-shared-env.json'),
  ];

  for (const target of writeTargets) {
    try {
      const dir = path.dirname(target);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      let existing: Record<string, string> = {};
      if (fs.existsSync(target)) {
        try {
          existing = JSON.parse(fs.readFileSync(target, 'utf8')) || {};
        } catch {}
      }
      const merged = { ...existing, ...toSync };
      fs.writeFileSync(target, JSON.stringify(merged, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch {}
  }
}

function readServerDotEnvFiles(): Record<string, string> {
  const cwd = process.cwd();
  const searchDirs = Array.from(
    new Set([
      // Sibling / parent Hostinger main domain directories so adult.grouplinks.app inherits grouplinks.app .env automatically
      path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app', 'public_html'),
      path.resolve(cwd, '..', '..', '..', 'domains', 'grouplinks.app'),
      path.resolve(cwd, '..', '..', 'domains', 'grouplinks.app', 'public_html'),
      path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html'),
      path.resolve(cwd, '..', '..', 'grouplinks.app'),
      path.resolve(cwd, '..', 'grouplinks.app', 'public_html'),
      path.resolve(cwd, '..', 'grouplinks.app'),
      path.resolve(cwd, '..', 'public_html'),
      path.resolve(cwd, '..', '..', '..'),
      path.resolve(cwd, '..', '..'),
      path.resolve(cwd, '..'),
      cwd,
    ])
  );
  const candidates: string[] = [];
  for (const dir of searchDirs) {
    candidates.push(path.join(dir, '.env'));
    candidates.push(path.join(dir, '.env.production'));
    candidates.push(path.join(dir, '.env.local'));
  }

  const sharedJsonCandidates = getSharedRuntimeEnvPaths(cwd);

  let combinedMtime = 0;
  for (const filePath of [...candidates, ...sharedJsonCandidates]) {
    try {
      if (fs.existsSync(filePath)) {
        combinedMtime += fs.statSync(filePath).mtimeMs;
      }
    } catch {}
  }

  if (cachedDotEnv && cachedDotEnv.mtimeMs === combinedMtime) {
    return cachedDotEnv.values;
  }

  const merged: Record<string, string> = {};

  // 1. Read shared runtime env JSON caches from sibling/parent directories first (lowest priority fallback)
  for (const jsonPath of sharedJsonCandidates) {
    try {
      if (fs.existsSync(jsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' && v.trim() !== '') {
              merged[k] = v.trim();
            }
          }
        }
      }
    } catch {}
  }

  // 2. Read .env / .env.production / .env.local from sibling main domain up to current cwd
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = dotenv.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.trim() !== '') {
            merged[k] = v.trim();
          }
        }
      }
    } catch {}
  }

  syncProcessEnvToSharedCache(cwd, merged);

  cachedDotEnv = { mtimeMs: combinedMtime, values: merged };
  return merged;
}

/**
 * Resolves a server-side environment variable dynamically.
 * Host/runtime `process.env` values always take precedence; falls back to local or main-domain
 * (`grouplinks.app`) `.env` / `.env.local` / shared runtime config when `process.env[key]` is empty.
 */
export function getServerEnv(key: string): string {
  const fromProcess = (process.env[key] || '').trim();
  const dotEnv = readServerDotEnvFiles();
  if (fromProcess) return fromProcess;
  return (dotEnv[key] || '').trim();
}
