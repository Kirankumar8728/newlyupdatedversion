import { NextRequest, NextResponse } from 'next/server';
import { getUserByReferralCode, recordCreditTransaction } from '@/src/lib/user-dal';
import { resolveAuthContext } from '@/src/lib/auth-helpers';
import { extractClientIp } from '@/src/lib/login-lockout';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';
import {
  trackVisitorSharePageView,
  VISITOR_SHARE_REWARD_CREDITS,
} from '@/src/lib/earn-tasks-store';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const rate = checkRateLimit(req, {
      keyPrefix: 'visitor_share_track',
      limit: 60,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate.retryAfterSeconds, 'Too many tracking requests.');
    }

    const body = await req.json();
    const { refCode, visitorId, pagePath } = body || {};

    if (!refCode || typeof refCode !== 'string' || !visitorId || typeof visitorId !== 'string') {
      return NextResponse.json(
        { success: false, error: 'refCode and visitorId are required.' },
        { status: 400 }
      );
    }

    const cleanCode = refCode.trim().slice(0, 64);
    const cleanVisitorId = visitorId.trim().slice(0, 128);
    const cleanPath = typeof pagePath === 'string' ? pagePath.slice(0, 300) : '/';

    const referrer = await getUserByReferralCode(cleanCode);
    if (!referrer) {
      return NextResponse.json({
        success: true,
        tracked: false,
        reason: 'Unknown referral code',
      });
    }

    // Check if the current browser is logged in as the referrer (prevent self-referral)
    const auth = await resolveAuthContext(req).catch(() => ({ isAuthenticated: false, userId: undefined }));
    const clientIp = extractClientIp(req);

    const trackResult = trackVisitorSharePageView({
      referrerUserId: referrer.id,
      referrerCode: referrer.referralCode || cleanCode,
      visitorId: cleanVisitorId,
      ip: clientIp,
      pagePath: cleanPath,
      currentUserId: auth.isAuthenticated ? auth.userId : null,
    });

    let credited = false;
    if (trackResult.newlyQualified && trackResult.rewardAmount > 0) {
      const txResult = await recordCreditTransaction(
        referrer.id,
        'VISITOR_SHARE_REWARD',
        VISITOR_SHARE_REWARD_CREDITS,
        `Visitor Link Share reward (+${VISITOR_SHARE_REWARD_CREDITS} credits): visitor viewed ${trackResult.pagesCount} pages`,
        cleanVisitorId,
        {
          visitorId: cleanVisitorId,
          pagesViewed: trackResult.pagesCount,
          referralCode: cleanCode,
        }
      );
      credited = Boolean(txResult.success);
    }

    return NextResponse.json({
      success: true,
      tracked: trackResult.tracked,
      pagesCount: trackResult.pagesCount,
      qualified: trackResult.newlyQualified || trackResult.alreadyQualified,
      credited,
      rewardAmount: credited ? VISITOR_SHARE_REWARD_CREDITS : 0,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to track visitor share' },
      { status: 500 }
    );
  }
}
