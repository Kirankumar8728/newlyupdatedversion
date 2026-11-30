import { NextRequest, NextResponse } from 'next/server';
import { getGroupPopularityRank } from '@/src/lib/groups-dal';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const cleanId = (id || '').trim();
    if (!cleanId) {
      return NextResponse.json(
        { success: false, error: 'Missing group id.' },
        { status: 400, headers: REALTIME_NO_CACHE_HEADERS }
      );
    }

    const rank = await getGroupPopularityRank(cleanId);
    return NextResponse.json(
      { success: true, rank },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to compute group popularity rank.' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}
