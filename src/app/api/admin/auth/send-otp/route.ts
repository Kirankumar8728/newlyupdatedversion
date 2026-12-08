import { NextRequest, NextResponse } from 'next/server';
import {
  sendAdminLoginOtpServer,
  getAdminPortalScope,
  relayAdultAdminAuthToMainDomain,
} from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';
import { checkLoginIpLockout } from '@/src/lib/login-lockout';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
};

export async function POST(req: NextRequest) {
  const portal = getAdminPortalScope(req);
  const lockoutScope = portal === 'adult' ? 'admin_adult' : 'admin';

  const ipLock = checkLoginIpLockout(req, lockoutScope);
  if (ipLock.blocked) {
    return NextResponse.json(
      {
        success: false,
        portal,
        locked: true,
        retryAfterSeconds: ipLock.retryAfterSeconds,
        error: ipLock.message,
      },
      {
        status: 429,
        headers: { ...NO_CACHE_HEADERS, 'Retry-After': String(ipLock.retryAfterSeconds) },
      }
    );
  }

  // Rate limit: 5 requests per 5 minutes per IP per portal
  const rateLimit = checkRateLimit(req, {
    keyPrefix: `admin_send_otp_${portal}`,
    limit: 5,
    windowMs: 5 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many OTP requests. Please wait before requesting another code.');
  }

  try {
    const body = await req.json().catch(() => ({}));
    const result = await sendAdminLoginOtpServer(portal);

    if (!result.success && portal === 'adult' && result.configMissing) {
      const relayed = await relayAdultAdminAuthToMainDomain('/api/admin/auth/send-otp', body, req);
      if (relayed && relayed.data?.success) {
        return NextResponse.json(
          {
            ...relayed.data,
            portal: 'adult',
          },
          { headers: NO_CACHE_HEADERS }
        );
      }
    }

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          portal,
          error: result.error || 'Failed to dispatch email verification code.',
          hint: result.message || undefined,
        },
        { status: result.configMissing ? 400 : 422, headers: NO_CACHE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: true,
        portal,
        message: result.message,
        provider: result.provider,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error('[Admin Auth Send-OTP Error]', error);
    return NextResponse.json(
      { success: false, portal, error: 'Error dispatching OTP.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
