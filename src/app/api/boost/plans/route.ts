import { NextResponse } from 'next/server';
import { getDynamicBoostPlans } from '@/src/lib/economy-settings';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      success: true,
      plans: getDynamicBoostPlans(),
    },
    { headers: REALTIME_NO_CACHE_HEADERS }
  );
}
