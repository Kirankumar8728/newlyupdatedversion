import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import { readCdnFileBuffer } from '@/src/lib/r2';

export const dynamic = 'force-dynamic';

const MIME_BY_EXT: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
};

interface RouteParams {
  params: Promise<{ path: string[] }>;
}

function buildAssetHeaders(contentType: string, contentLength: number): Record<string, string> {
  return {
    'Content-Type': contentType,
    'Content-Length': String(contentLength),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'X-CDN-Origin': 'cdn.grouplinks.app',
  };
}

function resolveAsset(segments: string[]) {
  if (!Array.isArray(segments) || segments.length === 0) return null;
  const relPath = segments.join('/');
  const ext = path.extname(relPath).toLowerCase();
  const contentType = MIME_BY_EXT[ext];
  if (!contentType) return null;

  const asset = readCdnFileBuffer(relPath);
  if (!asset) return null;

  return {
    buffer: asset.buffer,
    contentType,
  };
}

export async function GET(_req: NextRequest, { params }: RouteParams) {
  const { path: segments } = await params;
  const resolved = resolveAsset(segments);

  if (!resolved) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: {
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return new NextResponse(new Uint8Array(resolved.buffer), {
    status: 200,
    headers: buildAssetHeaders(resolved.contentType, resolved.buffer.length),
  });
}

export async function HEAD(_req: NextRequest, { params }: RouteParams) {
  const { path: segments } = await params;
  const resolved = resolveAsset(segments);

  if (!resolved) {
    return new NextResponse(null, { status: 404 });
  }

  return new NextResponse(null, {
    status: 200,
    headers: buildAssetHeaders(resolved.contentType, resolved.buffer.length),
  });
}
