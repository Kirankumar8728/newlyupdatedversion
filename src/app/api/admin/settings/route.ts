import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/src/lib/admin-auth';
import { getContentSettings, updateContentSettings } from '@/src/lib/content-settings';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }
  const settings = getContentSettings();
  return NextResponse.json(settings, { headers: REALTIME_NO_CACHE_HEADERS });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }
  const body = await req.json();
  const updatedSettings = updateContentSettings({
    ...body,
    updatedBy: 'admin',
  });
  return NextResponse.json(updatedSettings, { headers: REALTIME_NO_CACHE_HEADERS });
}
