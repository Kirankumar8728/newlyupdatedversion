import { NextResponse } from 'next/server';
import { getEconomySettings } from '@/src/lib/economy-settings';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const economy = getEconomySettings();
    return NextResponse.json(
      {
        success: true,
        economy,
        rewards: economy.rewards,
        pointsPackages: economy.pointsPackages,
        customPoints: economy.customPoints,
        boostPlans: economy.boostPlans,
        payment: economy.payment,
      },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load platform economy settings' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}
