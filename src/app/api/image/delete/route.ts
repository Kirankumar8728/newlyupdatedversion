import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { updateGroup } from '@/src/lib/groups-dal';
import { revalidatePath } from 'next/cache';
import { clearGroupsFromRam } from '@/src/lib/groups-store';
import { requireAdmin } from '@/src/lib/admin-auth';
import { verifySameOrigin } from '@/src/lib/security';

const ALLOWED_IMAGE_ROOTS = [
  path.resolve(process.cwd(), 'public', 'image'),
  path.resolve(process.cwd(), 'public', 'images'),
  path.resolve(process.cwd(), 'public', 'uploads'),
];

function isPathInsideAllowedRoots(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  return ALLOWED_IMAGE_ROOTS.some(
    root => resolved !== root && resolved.startsWith(root + path.sep)
  );
}

export async function POST(req: NextRequest) {
  const originCheck = verifySameOrigin(req);
  if (!originCheck.valid) {
    return originCheck.response!;
  }

  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const { url, groupId } = await req.json();

    if (!url || !groupId) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // 1. Parse and sanitize clean relative path from URL
    const rawRelPath = String(url)
      .trim()
      .replace(/^https?:\/\/[^\/]+/i, '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');

    if (!rawRelPath || rawRelPath.includes('..') || rawRelPath.includes('\0')) {
      return NextResponse.json({ error: 'Invalid image path' }, { status: 400 });
    }

    const candidates: string[] = [path.resolve(process.cwd(), 'public', rawRelPath)];
    if (rawRelPath.startsWith('image/')) {
      candidates.push(path.resolve(process.cwd(), 'public', rawRelPath.replace(/^image\//, 'images/')));
    } else if (rawRelPath.startsWith('images/')) {
      candidates.push(path.resolve(process.cwd(), 'public', rawRelPath.replace(/^images\//, 'image/')));
    }

    const safeCandidates = candidates.filter(isPathInsideAllowedRoots);

    for (const filePath of safeCandidates) {
      try {
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          fs.unlinkSync(filePath);
          const dirPath = path.dirname(filePath);
          if (isPathInsideAllowedRoots(dirPath) && fs.existsSync(dirPath) && fs.readdirSync(dirPath).length === 0) {
            fs.rmdirSync(dirPath);
          }
        }
      } catch (fileErr) {
        console.warn('[IMAGE DELETE FILE WARNING]:', fileErr);
      }
    }

    // 2. Clear both imageUrl and bannerUrl in database record
    await updateGroup(groupId, {
      imageUrl: '',
      bannerUrl: '',
      updatedAt: new Date().toISOString(),
    });

    try {
      clearGroupsFromRam();
      revalidatePath('/', 'layout');
      revalidatePath('/');
    } catch {}

    return NextResponse.json({ success: true, message: 'Image permanently deleted.' });
  } catch (error: any) {
    console.error('Error deleting image:', error);
    return NextResponse.json({ error: error?.message || 'Failed to delete image' }, { status: 500 });
  }
}
