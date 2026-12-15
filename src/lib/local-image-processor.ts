import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { computeImageHash, isKnownAdultImageHash } from './image-hash-db';
import { uploadToCdn, readCdnFileBuffer } from './r2';
import { isSafeExternalHttpUrl } from './security';

try {
  sharp.cache(false);
  sharp.concurrency(1);
} catch {}

export interface ProcessedImageResult {
  success: boolean;
  imageUrl?: string;
  imageHash?: string;
  isKnownAdult?: boolean;
  error?: string;
}

function sanitizeTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return cleaned || 'group';
}

/**
 * Validates, compresses and stores images as WebP.
 * Prevents non-image files (scripts/hacking tools) from being stored.
 * For adult groups, images are NEVER stored on the server disk.
 */
export async function processAndStoreImageLocally(
  sourceInput: string | Buffer,
  platform: string = 'whatsapp',
  groupTitle: string = 'group-icon',
  isAdult: boolean = false
): Promise<ProcessedImageResult> {
  try {
    let inputBuffer: Buffer;

    if (Buffer.isBuffer(sourceInput)) {
      inputBuffer = sourceInput;
    } else if (typeof sourceInput === 'string') {
      const cleanUrl = sourceInput.trim().replace(/&amp;/g, '&');

      // Already stored locally via /api/cdn/... — reuse directly without re-downloading!
      if (cleanUrl.startsWith('/api/cdn/')) {
        const relKey = cleanUrl.replace(/^\/api\/cdn\//, '');
        const existingLocal = readCdnFileBuffer(relKey);
        if (existingLocal && existingLocal.buffer.length >= 50) {
          return { success: true, imageUrl: cleanUrl, isKnownAdult: false };
        }
        return { success: false, error: 'Local CDN image not found on disk' };
      }

      // Already stored on local disk under https://cdn.grouplinks.app/... — serve via same-origin /api/cdn/...
      if (cleanUrl.toLowerCase().includes('cdn.grouplinks.app/')) {
        try {
          const parsed = new URL(cleanUrl);
          if (parsed.hostname.toLowerCase() === 'cdn.grouplinks.app') {
            const existingLocal = readCdnFileBuffer(parsed.pathname);
            if (existingLocal && existingLocal.buffer.length >= 50) {
              return { success: true, imageUrl: `/api/cdn/${existingLocal.key}`, isKnownAdult: false };
            }
          }
        } catch {}
      }

      if (cleanUrl.startsWith('data:image/')) {
        const base64Data = cleanUrl.includes(';base64,')
          ? cleanUrl.split(';base64,')[1]
          : cleanUrl.split(',')[1];
        if (!base64Data) {
          return { success: false, error: 'Invalid base64 data URI' };
        }
        inputBuffer = Buffer.from(base64Data, 'base64');
      } else {
        if (!isSafeExternalHttpUrl(cleanUrl)) {
          return { success: false, error: 'Rejected unsafe or non-public image URL' };
        }

        const fetchImageWithHeaders = async (ua: string) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 8000);
          try {
            return await fetch(cleanUrl, {
              headers: {
                'User-Agent': ua,
                'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
              },
              referrerPolicy: 'no-referrer',
              redirect: 'follow',
              signal: controller.signal,
            });
          } catch {
            return null;
          } finally {
            clearTimeout(timeoutId);
          }
        };

        let res = await fetchImageWithHeaders(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        );
        if (!res || !res.ok) {
          res = await fetchImageWithHeaders('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)');
        }

        if (!res || !res.ok) {
          // Do NOT overwrite a valid platform URL with a synthetic initials fallback SVG; let caller keep the live platform URL
          return { success: false, error: `Upstream image fetch returned status ${res?.status || 0}` };
        }

        const arrayBuffer = await res.arrayBuffer();
        inputBuffer = Buffer.from(arrayBuffer);
      }
    } else {
      return { success: false, error: 'Invalid image input source' };
    }

    if (!inputBuffer || inputBuffer.length < 100) {
      return { success: false, error: 'Image file too small or empty' };
    }

    if (inputBuffer.length > 10 * 1024 * 1024) {
      return { success: false, error: 'Image file exceeds 10MB limit' };
    }

    // SECURITY: Verify it's actually an image and not a script/malicious file
    // Sharp will throw if it cannot parse the buffer as an image
    let metadata;
    try {
      metadata = await sharp(inputBuffer).metadata();
    } catch (e) {
      return { success: false, error: 'File is not a valid image or format is unsupported' };
    }

    if (!metadata.format || !['jpeg', 'png', 'webp', 'gif', 'avif', 'svg', 'heif'].includes(metadata.format)) {
      return { success: false, error: `Unsupported image format: ${metadata.format}` };
    }

    // Compute SHA-256 hash for adult check and unique naming
    const imageHash = await computeImageHash(inputBuffer);
    const isKnownAdult = imageHash ? isKnownAdultImageHash(imageHash) : false;

    // FOR ADULT GROUPS OR KNOWN ADULT IMAGES: Strictly do NOT store images on server disk.
    if (isAdult || isKnownAdult) {
      if (typeof sourceInput === 'string' && (sourceInput.startsWith('http') || sourceInput.startsWith('data:image/'))) {
        return { success: true, imageUrl: sourceInput, imageHash: imageHash || undefined, isKnownAdult: true };
      }
      return { success: true, imageUrl: '', imageHash: imageHash || undefined, isKnownAdult: true };
    }

    // WebP compression & thumbnail resizing using sharp (strips any embedded scripts/metadata)
    let resizedWebpBuffer = await sharp(inputBuffer)
      .rotate()
      .resize(400, 400, {
        fit: 'cover',
        position: 'attention',
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4, lossless: false })
      .toBuffer();

    // Keep file size lightweight (< 25KB) while preserving crisp icon detail
    let quality = 75;
    while (resizedWebpBuffer.length > 25 * 1024 && quality > 30) {
      quality -= 15;
      resizedWebpBuffer = await sharp(inputBuffer)
        .rotate()
        .resize(256, 256, {
          fit: 'cover',
          position: 'attention',
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 4, lossless: false })
        .toBuffer();
    }

    // Save directly to persistent local CDN storage (served via /api/cdn/...)
    const cleanPlatform = sanitizeTitle(platform || 'other');
    const cleanTitle = sanitizeTitle(groupTitle || 'group');
    const shortHash = imageHash ? imageHash.substring(0, 8) : crypto.randomBytes(4).toString('hex');
    const fileName = `${cleanTitle}-${shortHash}.webp`;
    const key = `image/${cleanPlatform}/upload/${fileName}`;

    const publicUrl = await uploadToCdn(key, resizedWebpBuffer);

    return {
      success: true,
      imageUrl: publicUrl,
      imageHash: imageHash || undefined,
      isKnownAdult: false,
    };
  } catch (err: any) {
    console.warn('[Local Image Processor Warning]:', err);
    if (typeof sourceInput === 'string' && (sourceInput.startsWith('http') || sourceInput.startsWith('/api/cdn/'))) {
      return { success: true, imageUrl: sourceInput };
    }
    return { success: false, error: err.message || 'Image processing failed' };
  }
}

export async function generateFallbackImage(platform: string, groupTitle: string): Promise<ProcessedImageResult> {
  const cleanPlatform = sanitizeTitle(platform || 'whatsapp');
  const cleanTitle = sanitizeTitle(groupTitle || 'group');
  
  const initials = groupTitle.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
  const svg = `<svg width="150" height="150" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#4f46e5" />
    <text x="50%" y="50%" font-family="sans-serif" font-size="60" fill="white" text-anchor="middle" dy=".3em">${initials}</text>
  </svg>`;
  
  const webpBuffer = await sharp(Buffer.from(svg)).webp().toBuffer();
  const key = `images/${cleanPlatform}/${cleanTitle}/image1.webp`;
  const publicUrl = await uploadToCdn(key, webpBuffer);
  
  return {
    success: true,
    imageUrl: publicUrl
  };
}
