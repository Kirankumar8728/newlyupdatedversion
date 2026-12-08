import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

let cachedDotEnv: { mtimeMs: number; values: Record<string, string> } | null = null;

function readServerDotEnvFiles(): Record<string, string> {
  const cwd = process.cwd();
  const searchDirs = Array.from(
    new Set([
      path.resolve(cwd, '..', '..'),
      path.resolve(cwd, '..'),
      cwd,
    ])
  );
  const candidates: string[] = [];
  for (const dir of searchDirs) {
    candidates.push(path.join(dir, '.env'));
    candidates.push(path.join(dir, '.env.local'));
  }

  let combinedMtime = 0;
  for (const filePath of candidates) {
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

  cachedDotEnv = { mtimeMs: combinedMtime, values: merged };
  return merged;
}

/**
 * Resolves a server-side environment variable dynamically.
 * Host/runtime `process.env` values always take precedence; falls back to `.env` / `.env.local`
 * when `process.env[key]` is empty so edits to `.env` apply cleanly on the server.
 */
export function getServerEnv(key: string): string {
  const fromProcess = (process.env[key] || '').trim();
  if (fromProcess) return fromProcess;
  const dotEnv = readServerDotEnvFiles();
  return (dotEnv[key] || '').trim();
}
