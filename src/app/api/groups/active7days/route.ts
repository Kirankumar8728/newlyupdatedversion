import { NextRequest, NextResponse } from 'next/server';
import { get7DayTrending } from '@/src/lib/groups-dal';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const platform = searchParams.get('platform') || undefined;
    const limit = Math.min(200, Math.max(10, parseInt(searchParams.get('limit') || '50', 10) || 50));

    const data = await get7DayTrending(platform, limit);

    return NextResponse.json(
      {
        success: true,
        ...data,
      },
      {
        headers: REALTIME_NO_CACHE_HEADERS,
      }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load 7-day rankings.' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}
