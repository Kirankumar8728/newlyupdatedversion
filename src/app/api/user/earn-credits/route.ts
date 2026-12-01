import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthContext } from '@/src/lib/auth-helpers';
import { recordCreditTransaction } from '@/src/lib/user-dal';
import { checkRateLimitAsync, rateLimitResponse } from '@/src/lib/rate-limit';
import {
  EARN_TASK_CONFIGS,
  EarnTaskType,
  getEarnTaskConfig,
  hasUserClaimedTask,
  recordTaskClaimed,
  getUserTaskClaimStatus,
} from '@/src/lib/earn-tasks-store';

export const dynamic = 'force-dynamic';

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await checkRateLimitAsync(req, {
      limit: 15,
      windowMs: 60 * 1000,
      keyPrefix: 'earn_credits',
    });
    if (!rateCheck.allowed) {
      return rateLimitResponse(rateCheck.retryAfterSeconds, 'Too many requests. Please wait.', 15);
    }

    const auth = await resolveAuthContext(req);
    if (!auth.isAuthenticated || !auth.userId) {
      return NextResponse.json(
        { success: false, error: 'Please log in to earn credits.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    const body = await req.json();
    const { taskType, groupTitle, groupId } = body || {};

    if (!taskType || !(taskType in EARN_TASK_CONFIGS)) {
      return NextResponse.json(
        { success: false, error: 'Invalid or unsupported earn task type.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const typedTask = taskType as EarnTaskType;
    const config = getEarnTaskConfig(typedTask);

    // Enforce strict server-side deduplication (disk + MySQL) so rewards NEVER recur on re-login
    const alreadyClaimed = await hasUserClaimedTask(auth.userId, typedTask);
    if (alreadyClaimed) {
      const taskClaimStatus = await getUserTaskClaimStatus(auth.userId);
      const errMsg =
        config.cadence === 'once'
          ? `You have already completed "${config.label}". This one-time reward cannot be claimed again.`
          : `You have already claimed "${config.label}" for today. Please come back tomorrow!`;
      return NextResponse.json(
        {
          success: false,
          alreadyClaimed: true,
          taskClaimStatus,
          error: errMsg,
        },
        { status: 409, headers: NO_CACHE_HEADERS }
      );
    }

    const reason = config.reasonTemplate(groupTitle);
    const result = await recordCreditTransaction(
      auth.userId,
      'REWARD',
      config.reward,
      reason,
      groupId || typedTask,
      {
        taskType: typedTask,
        cadence: config.cadence,
      }
    );

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || 'Failed to record credits.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    // Persist claim permanently on disk so re-login / restarts never re-award credits
    recordTaskClaimed(auth.userId, typedTask, config.reward);
    const taskClaimStatus = await getUserTaskClaimStatus(auth.userId);

    return NextResponse.json(
      {
        success: true,
        newBalance: result.newBalance,
        rewardAmount: config.reward,
        cadence: config.cadence,
        taskClaimStatus,
        message: `Successfully credited +${config.reward} credit${config.reward === 1 ? '' : 's'} to your account!`,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to process reward' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
