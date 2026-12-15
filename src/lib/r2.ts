import fs from 'fs';
import path from 'path';
import { getServerEnv } from './env-loader';

/**
 * Direct CDN Subdomain Storage Engine (cdn.grouplinks.app)
 * Replaces Cloudflare R2 completely with persistent local/subdomain disk storage
 * served directly via https://cdn.grouplinks.app (both static Hostinger subdomain folders
 * and Next.js /api/cdn/[...path] routing).
 */

export const CDN_PUBLIC_DOMAIN = (
  getServerEnv('CDN_PUBLIC_DOMAIN') ||
  getServerEnv('NEXT_PUBLIC_CDN_DOMAIN') ||
  'https://cdn.grouplinks.app'
).replace(/\/+$/, '');

// Backwards-compatible alias for existing imports
export const R2_PUBLIC_CDN_DOMAIN = CDN_PUBLIC_DOMAIN;

const isServerless = process.env.VERCEL === '1';

function getCandidateCdnDirectories(): string[] {
  const cwd = process.cwd();
  const explicitDir = getServerEnv('CDN_STORAGE_DIR');
  const dirs: string[] = [];

  if (explicitDir) {
    dirs.push(path.resolve(explicitDir));
  }

  // Auto-detect Hostinger cdn.grouplinks.app document roots if present on the server
  const hostingerCdnRoots = [
    path.resolve(cwd, '..', '..', 'cdn.grouplinks.app', 'public_html'),
    path.resolve(cwd, '..', 'cdn.grouplinks.app', 'public_html'),
    path.resolve(cwd, '..', '..', '..', 'domains', 'cdn.grouplinks.app', 'public_html'),
    path.resolve(cwd, '..', '..', 'domains', 'cdn.grouplinks.app', 'public_html'),
    path.resolve(cwd, '..', 'public_html', 'cdn'),
    path.resolve(cwd, '..', '..', 'grouplinks.app', 'public_html', 'cdn'),
  ];

  for (const dir of hostingerCdnRoots) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        dirs.push(dir);
      }
    } catch {}
  }

  // Deployment-proof persistent CDN folder outside Git checkout so GitHub pushes never wipe images
  if (!isServerless) {
    dirs.push(path.resolve(cwd, '..', '.grouplinks-cdn'));
    dirs.push(path.join(cwd, '.data', 'cdn'));
    dirs.push(path.join(cwd, 'public', 'cdn'));
  }

  dirs.push(path.join('/tmp', '.grouplinks-cdn'));

  return Array.from(new Set(dirs));
}

/**
 * Resolves the primary writable directory for cdn.grouplinks.app assets.
 */
export function resolvePrimaryCdnDir(): string {
  const candidates = getCandidateCdnDirectories();
  for (const dir of candidates) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      continue;
    }
  }
  const fallback = path.join('/tmp', '.grouplinks-cdn');
  try {
    fs.mkdirSync(fallback, { recursive: true });
  } catch {}
  return fallback;
}

/**
 * Sanitizes a relative storage key (e.g., "image/whatsapp/upload/my-group-1234abcd.webp")
 * and prevents directory traversal attacks.
 */
export function sanitizeCdnKey(rawKey: string): string {
  const cleaned = String(rawKey || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..' && !seg.startsWith('.'))
    .map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, '-'))
    .join('/');

  if (!cleaned) {
    throw new Error('Invalid CDN asset key');
  }
  return cleaned;
}

export function isCdnStorageConfigured(): boolean {
  return true;
}

// Backwards-compatible alias (always true — uses cdn.grouplinks.app directly, no Cloudflare R2)
export function isR2CredentialsConfigured(): boolean {
  return isCdnStorageConfigured();
}

/**
 * Saves an asset buffer directly to cdn.grouplinks.app persistent storage
 * and returns its public https://cdn.grouplinks.app/... URL.
 */
export async function uploadToCdn(key: string, buffer: Buffer): Promise<string> {
  const safeKey = sanitizeCdnKey(key);
  const primaryDir = resolvePrimaryCdnDir();
  const targetPath = path.resolve(primaryDir, safeKey);

  // Strict path traversal guard
  const normalizedRoot = path.resolve(primaryDir) + path.sep;
  if (!targetPath.startsWith(normalizedRoot)) {
    throw new Error('Blocked unsafe CDN storage path');
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buffer);

  // If a separate Hostinger static cdn.grouplinks.app folder AND parent persistent folder both exist, mirror to parent backup too
  const parentMirror = path.resolve(process.cwd(), '..', '.grouplinks-cdn');
  if (!isServerless && path.resolve(primaryDir) !== parentMirror) {
    try {
      const mirrorPath = path.resolve(parentMirror, safeKey);
      if (mirrorPath.startsWith(parentMirror + path.sep)) {
        fs.mkdirSync(path.dirname(mirrorPath), { recursive: true });
        fs.writeFileSync(mirrorPath, buffer);
      }
    } catch {}
  }

  // Always serve via same-origin /api/cdn/... (backed by persistent disk) unless external CDN origin is explicitly opted in
  const useExternalOrigin = process.env.USE_EXTERNAL_CDN_ORIGIN === 'true';
  return useExternalOrigin ? `${CDN_PUBLIC_DOMAIN}/${safeKey}` : `/api/cdn/${safeKey}`;
}

// Backwards-compatible export name used across existing API routes and actions
export async function uploadToR2(key: string, buffer: Buffer): Promise<string> {
  return uploadToCdn(key, buffer);
}

/**
 * Reads a stored CDN file buffer from any of the resolved cdn.grouplinks.app directories.
 * Used by /api/cdn/[...path] when cdn.grouplinks.app is routed through Next.js.
 */
export function readCdnFileBuffer(rawKey: string): { buffer: Buffer; filePath: string; key: string } | null {
  let safeKey: string;
  try {
    safeKey = sanitizeCdnKey(rawKey);
  } catch {
    return null;
  }

  const dirs = getCandidateCdnDirectories();
  // Also allow checking legacy public/blog-uploads or public/ paths if requested
  const cwdPublic = path.join(process.cwd(), 'public');
  if (!dirs.includes(cwdPublic)) {
    dirs.push(cwdPublic);
  }

  for (const dir of dirs) {
    try {
      const normalizedRoot = path.resolve(dir) + path.sep;
      const fullPath = path.resolve(dir, safeKey);
      if (!fullPath.startsWith(normalizedRoot)) continue;
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        return {
          buffer: fs.readFileSync(fullPath),
          filePath: fullPath,
          key: safeKey,
        };
      }
    } catch {}
  }

  return null;
}

export interface R2LookupIndex {
  allKeys: Set<string>;
  uploadPrefixes: Map<string, string>;
  legacyImagesPrefixes: Map<string, string>;
  totalObjects: number;
}

export type CdnLookupIndex = R2LookupIndex;

function sanitizeSegment(value: string): string {
  return (
    (value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'group'
  );
}

function walkDirectoryKeys(rootDir: string, currentDir: string, outKeys: Set<string>, depth = 0): void {
  if (depth > 6) return;
  try {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walkDirectoryKeys(rootDir, fullPath, outKeys, depth + 1);
      } else if (entry.isFile()) {
        const relKey = path.relative(rootDir, fullPath).replace(/\\/g, '/');
        if (relKey) {
          outKeys.add(relKey);
        }
      }
    }
  } catch {}
}

/**
 * Indexes all existing image assets stored in the cdn.grouplinks.app storage directories
 * so bulk image verification and restoration run instantly without any external S3/R2 calls.
 */
export async function buildR2LookupIndex(): Promise<R2LookupIndex | null> {
  const allKeys = new Set<string>();
  const uploadPrefixes = new Map<string, string>();
  const legacyImagesPrefixes = new Map<string, string>();

  try {
    const dirs = getCandidateCdnDirectories();
    for (const dir of dirs) {
      if (fs.existsSync(dir)) {
        walkDirectoryKeys(dir, dir, allKeys);
      }
    }

    for (const key of allKeys) {
      // Pattern 1: image/{platform}/upload/{cleanTitle}-{hash8}.webp
      if (key.startsWith('image/')) {
        const match = key.match(/^image\/([^/]+)\/upload\/(.+)-[a-f0-9]{6,12}\.webp$/i);
        if (match) {
          const prefixKey = `${match[1].toLowerCase()}::${match[2].toLowerCase()}`;
          if (!uploadPrefixes.has(prefixKey)) {
            uploadPrefixes.set(prefixKey, key);
          }
        }
      }

      // Pattern 2: images/{platform}/{cleanTitle}/image1.webp
      if (key.startsWith('images/')) {
        const match = key.match(/^images\/([^/]+)\/([^/]+)\//i);
        if (match) {
          const prefixKey = `${match[1].toLowerCase()}::${match[2].toLowerCase()}`;
          if (!legacyImagesPrefixes.has(prefixKey)) {
            legacyImagesPrefixes.set(prefixKey, key);
          }
        }
      }
    }

    return {
      allKeys,
      uploadPrefixes,
      legacyImagesPrefixes,
      totalObjects: allKeys.size,
    };
  } catch (err) {
    console.warn('[CDN Lookup Index] Failed to index cdn.grouplinks.app directories:', err);
    return null;
  }
}

export const buildCdnLookupIndex = buildR2LookupIndex;

/**
 * Verifies an HTTP/HTTPS image URL actually resolves with HTTP 2xx and an image Content-Type
 * (or exists locally on cdn.grouplinks.app storage).
 */
export async function verifyImageUrlLoads(url: string, timeoutMs: number = 4000): Promise<boolean> {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();

  // Fast local disk verification for same-origin /api/cdn/... URLs
  if (clean.startsWith('/api/cdn/')) {
    const localAsset = readCdnFileBuffer(clean.replace(/^\/api\/cdn\//, ''));
    return Boolean(localAsset && localAsset.buffer.length >= 50);
  }

  if (!clean.startsWith('http://') && !clean.startsWith('https://')) return false;

  // Fast local disk verification if this is a cdn.grouplinks.app URL we already store on disk
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.toLowerCase() === 'cdn.grouplinks.app') {
      const localAsset = readCdnFileBuffer(parsed.pathname);
      if (localAsset && localAsset.buffer.length >= 50) {
        return true;
      }
    }
  } catch {}

  const checkMethod = async (method: 'HEAD' | 'GET'): Promise<Response | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(clean, {
        method,
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; GroupLinksImageVerifier/1.0)',
          'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        signal: controller.signal,
      });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await checkMethod('HEAD');
  if (!res || res.status === 405 || res.status === 403) {
    res = await checkMethod('GET');
  }

  if (!res || !res.ok) return false;

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/plain')) {
    return false;
  }

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const size = parseInt(contentLengthHeader, 10);
    if (!Number.isNaN(size) && size < 50) {
      return false;
    }
  }

  return contentType === '' || contentType.startsWith('image/') || contentType.includes('octet-stream');
}

/**
 * Checks whether a group's icon already exists on cdn.grouplinks.app under known key conventions
 * and confirms it is readable from CDN disk or over HTTPS.
 */
export async function findExistingR2UrlForGroup(
  platform: string,
  title: string,
  idOrSlug: string,
  cdnIndex?: R2LookupIndex | null
): Promise<string | null> {
  const cleanPlatform = sanitizeSegment(platform || 'whatsapp');
  const cleanTitle = sanitizeSegment(title || 'group');
  const cleanId = (idOrSlug || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

  const candidates: string[] = [];

  if (cdnIndex) {
    const uploadHit = cdnIndex.uploadPrefixes.get(`${cleanPlatform}::${cleanTitle}`);
    if (uploadHit) candidates.push(`${CDN_PUBLIC_DOMAIN}/${uploadHit}`);

    if (cleanId) {
      const iconKey = `icons/group-${cleanId}.webp`;
      if (cdnIndex.allKeys.has(iconKey)) {
        candidates.push(`${CDN_PUBLIC_DOMAIN}/${iconKey}`);
      }
      const slugKey = `${cleanPlatform}::${sanitizeSegment(idOrSlug)}`;
      const slugUploadHit = cdnIndex.uploadPrefixes.get(slugKey);
      if (slugUploadHit) candidates.push(`${CDN_PUBLIC_DOMAIN}/${slugUploadHit}`);
    }

    const legacyHit = cdnIndex.legacyImagesPrefixes.get(`${cleanPlatform}::${cleanTitle}`);
    if (legacyHit) candidates.push(`${CDN_PUBLIC_DOMAIN}/${legacyHit}`);
  } else {
    if (cleanId) {
      candidates.push(`${CDN_PUBLIC_DOMAIN}/icons/group-${cleanId}.webp`);
    }
    candidates.push(`${CDN_PUBLIC_DOMAIN}/images/${cleanPlatform}/${cleanTitle}/image1.webp`);
  }

  for (const candidateUrl of Array.from(new Set(candidates))) {
    const loads = await verifyImageUrlLoads(candidateUrl, 3500);
    if (loads) {
      return candidateUrl;
    }
  }

  return null;
}

export const findExistingCdnUrlForGroup = findExistingR2UrlForGroup;
