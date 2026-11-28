import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { requireAdmin } from '@/src/lib/admin-auth';
import { uploadToR2, isR2CredentialsConfigured } from '@/src/lib/r2';
import { normalizeBlogSlug } from '@/src/lib/blog-seo';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function isPrivateOrDisallowedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    const contentType = req.headers.get('content-type') || '';
    let inputBuffer: Buffer | null = null;
    let nameHint = 'blog-image';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file');
      const slugHint = String(formData.get('slug') || '').trim();
      if (!(file instanceof File)) {
        return NextResponse.json({ success: false, error: 'Missing uploaded image file.' }, { status: 400 });
      }
      if (file.size > 8 * 1024 * 1024) {
        return NextResponse.json({ success: false, error: 'Image file exceeds 8MB maximum size.' }, { status: 400 });
      }
      nameHint = slugHint || file.name.replace(/\.[^.]+$/, '') || 'blog-image';
      inputBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      const imageUrl = String(body.imageUrl || '').trim();
      const slugHint = String(body.slug || '').trim();
      if (!imageUrl) {
        return NextResponse.json({ success: false, error: 'Image URL or file upload is required.' }, { status: 400 });
      }
      nameHint = slugHint || 'blog-image';

      if (imageUrl.startsWith('data:image/')) {
        const base64Data = imageUrl.includes(';base64,')
          ? imageUrl.split(';base64,')[1]
          : imageUrl.split(',')[1];
        if (!base64Data) {
          return NextResponse.json({ success: false, error: 'Invalid base64 image payload.' }, { status: 400 });
        }
        inputBuffer = Buffer.from(base64Data, 'base64');
      } else {
        if (isPrivateOrDisallowedUrl(imageUrl)) {
          return NextResponse.json({ success: false, error: 'Invalid or disallowed image URL.' }, { status: 400 });
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const remoteRes = await fetch(imageUrl, {
            redirect: 'follow',
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; GroupLinksBlogUploader/1.0)',
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            },
            signal: controller.signal,
          });
          if (!remoteRes.ok) {
            return NextResponse.json(
              { success: false, error: `Could not fetch remote image (HTTP ${remoteRes.status}).` },
              { status: 400 }
            );
          }
          inputBuffer = Buffer.from(await remoteRes.arrayBuffer());
        } finally {
          clearTimeout(timer);
        }
      }
    }

    if (!inputBuffer || inputBuffer.length < 100) {
      return NextResponse.json({ success: false, error: 'Image data is empty or invalid.' }, { status: 400 });
    }
    if (inputBuffer.length > 8 * 1024 * 1024) {
      return NextResponse.json({ success: false, error: 'Image exceeds 8MB size limit.' }, { status: 400 });
    }

    // Validate & optimize with Sharp while preserving editorial aspect ratio (max 1400px wide WebP)
    let metadata;
    try {
      metadata = await sharp(inputBuffer).metadata();
    } catch {
      return NextResponse.json({ success: false, error: 'Uploaded file is not a valid image.' }, { status: 400 });
    }

    if (!metadata.format || !['jpeg', 'png', 'webp', 'gif', 'avif', 'svg', 'heif'].includes(metadata.format)) {
      return NextResponse.json(
        { success: false, error: `Unsupported image format: ${metadata.format}` },
        { status: 400 }
      );
    }

    const webpBuffer = await sharp(inputBuffer)
      .rotate()
      .resize({ width: 1400, withoutEnlargement: true })
      .webp({ quality: 86, effort: 4 })
      .toBuffer();

    const hash8 = crypto.createHash('sha256').update(webpBuffer).digest('hex').slice(0, 8);
    const cleanName = (normalizeBlogSlug(nameHint) || 'article').slice(0, 50);
    const filename = `${cleanName}-${hash8}.webp`;
    const r2Key = `blog/images/${filename}`;

    if (isR2CredentialsConfigured()) {
      try {
        const cdnUrl = await uploadToR2(r2Key, webpBuffer);
        return NextResponse.json({
          success: true,
          url: cdnUrl,
          storage: 'r2',
          sizeBytes: webpBuffer.length,
        });
      } catch (r2Err) {
        console.warn('[Blog Image Upload] R2 upload failed, falling back to local public/blog-uploads:', r2Err);
      }
    }

    const localDir = path.join(process.cwd(), 'public', 'blog-uploads');
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.writeFileSync(path.join(localDir, filename), webpBuffer);

    return NextResponse.json({
      success: true,
      url: `/blog-uploads/${filename}`,
      storage: 'local',
      sizeBytes: webpBuffer.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to upload blog image.' },
      { status: 500 }
    );
  }
}
