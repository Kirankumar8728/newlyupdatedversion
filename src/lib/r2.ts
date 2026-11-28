import { S3Client, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucket = process.env.R2_BUCKET_NAME || 'grouplinks-assets';
export const R2_PUBLIC_CDN_DOMAIN = (process.env.R2_PUBLIC_DOMAIN || 'https://cdn.grouplinks.app').replace(/\/+$/, '');

export function isR2CredentialsConfigured(): boolean {
  return Boolean(accountId && accessKeyId && secretAccessKey);
}

const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: accessKeyId || '',
    secretAccessKey: secretAccessKey || '',
  },
});

export async function uploadToR2(key: string, buffer: Buffer): Promise<string> {
  await r2Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return `${R2_PUBLIC_CDN_DOMAIN}/${key}`;
}

export interface R2LookupIndex {
  allKeys: Set<string>;
  uploadPrefixes: Map<string, string>;
  legacyImagesPrefixes: Map<string, string>;
  totalObjects: number;
}

function sanitizeSegment(value: string): string {
  return (
    (value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'group'
  );
}

/**
 * Lists all objects in the R2 bucket in O(pages) calls so bulk restore
 * can match existing R2 images instantly without issuing per-group S3 queries.
 */
export async function buildR2LookupIndex(): Promise<R2LookupIndex | null> {
  if (!isR2CredentialsConfigured()) {
    return null;
  }

  const allKeys = new Set<string>();
  const uploadPrefixes = new Map<string, string>();
  const legacyImagesPrefixes = new Map<string, string>();

  try {
    let continuationToken: string | undefined;
    let pageCount = 0;

    do {
      const response = await r2Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          MaxKeys: 1000,
          ContinuationToken: continuationToken,
        })
      );

      for (const obj of response.Contents || []) {
        const key = obj.Key;
        if (!key) continue;
        allKeys.add(key);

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

      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
      pageCount++;
    } while (continuationToken && pageCount < 50);

    return {
      allKeys,
      uploadPrefixes,
      legacyImagesPrefixes,
      totalObjects: allKeys.size,
    };
  } catch (err) {
    console.warn('[R2 Lookup Index] Failed to list bucket objects:', err);
    return null;
  }
}

/**
 * Verifies an HTTP/HTTPS image URL actually resolves with HTTP 2xx and an image Content-Type
 * (and is not a Cloudflare/HTML error page or 404).
 */
export async function verifyImageUrlLoads(url: string, timeoutMs: number = 4000): Promise<boolean> {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) return false;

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
 * Checks whether a group's icon already exists inside Cloudflare R2 under known key conventions
 * and confirms it loads cleanly over HTTPS from cdn.grouplinks.app.
 */
export async function findExistingR2UrlForGroup(
  platform: string,
  title: string,
  idOrSlug: string,
  r2Index?: R2LookupIndex | null
): Promise<string | null> {
  const cleanPlatform = sanitizeSegment(platform || 'whatsapp');
  const cleanTitle = sanitizeSegment(title || 'group');
  const cleanId = (idOrSlug || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

  const candidates: string[] = [];

  if (r2Index) {
    const uploadHit = r2Index.uploadPrefixes.get(`${cleanPlatform}::${cleanTitle}`);
    if (uploadHit) candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/${uploadHit}`);

    if (cleanId) {
      const iconKey = `icons/group-${cleanId}.webp`;
      if (r2Index.allKeys.has(iconKey)) {
        candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/${iconKey}`);
      }
      const slugKey = `${cleanPlatform}::${sanitizeSegment(idOrSlug)}`;
      const slugUploadHit = r2Index.uploadPrefixes.get(slugKey);
      if (slugUploadHit) candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/${slugUploadHit}`);
    }

    const legacyHit = r2Index.legacyImagesPrefixes.get(`${cleanPlatform}::${cleanTitle}`);
    if (legacyHit) candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/${legacyHit}`);
  } else if (isR2CredentialsConfigured()) {
    try {
      const prefixRes = await r2Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: `image/${cleanPlatform}/upload/${cleanTitle}-`,
          MaxKeys: 5,
        })
      );
      for (const obj of prefixRes.Contents || []) {
        if (obj.Key) candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/${obj.Key}`);
      }
      if (cleanId) {
        candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/icons/group-${cleanId}.webp`);
      }
      candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/images/${cleanPlatform}/${cleanTitle}/image1.webp`);
    } catch {
      // Fall through to deterministic URL checks
    }
  } else {
    if (cleanId) {
      candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/icons/group-${cleanId}.webp`);
    }
    candidates.push(`${R2_PUBLIC_CDN_DOMAIN}/images/${cleanPlatform}/${cleanTitle}/image1.webp`);
  }

  for (const candidateUrl of Array.from(new Set(candidates))) {
    const loads = await verifyImageUrlLoads(candidateUrl, 3500);
    if (loads) {
      return candidateUrl;
    }
  }

  return null;
}
