import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { runDailyAutoNotification } from '@/src/lib/push-notifications';
import { requireAdmin } from '@/src/lib/admin-auth';

export const dynamic = 'force-dynamic';

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = req.headers.get('authorization') || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const headerSecret = (req.headers.get('x-cron-secret') || bearerToken).trim();

  if (cronSecret && headerSecret) {
    const givenBuf = Buffer.from(headerSecret);
    const expectedBuf = Buffer.from(cronSecret);
    if (givenBuf.length === expectedBuf.length && crypto.timingSafeEqual(givenBuf, expectedBuf)) {
      return true;
    }
  }

  const adminCheck = requireAdmin(req);
  return adminCheck.authorized;
}

export async function GET(req: NextRequest) {
  try {
    if (!isAuthorizedCron(req)) {
      return NextResponse.json({ success: false, error: 'Unauthorized cron caller' }, { status: 401 });
    }

    const result = await runDailyAutoNotification(false);
    return NextResponse.json({
      success: result.executed,
      message: result.reason || 'Auto notification executed',
      details: result
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
