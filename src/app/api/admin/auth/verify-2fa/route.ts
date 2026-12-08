import { NextRequest, NextResponse } from 'next/server';
import {
  verifyAdmin2FAServer,
  createAdminSessionToken,
  getAdminCookieOptions,
  getAdminPortalScope,
  getAdminCookieName,
  relayAdultAdminAuthToMainDomain,
} from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';
import { checkLoginIpLockout, recordFailedPasswordAttempt, clearLoginIpLockout } from '@/src/lib/login-lockout';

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

  // Rate limit: 10 attempts per 15 minutes per IP per portal
  const rateLimit = checkRateLimit(req, {
    keyPrefix: `admin_login_2fa_${portal}`,
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many 2FA verification attempts. Please wait before trying again.');
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { code } = body || {};

    if (!code) {
      return NextResponse.json(
        { success: false, portal, error: 'Verification code is required.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    let result = verifyAdmin2FAServer(code, portal);
    if ((!result.success || !result.token) && portal === 'adult') {
      const relayed = await relayAdultAdminAuthToMainDomain('/api/admin/auth/verify-2fa', { code }, req);
      if (relayed && relayed.data?.success) {
        const localAdultToken = createAdminSessionToken('adult');
        result = {
          success: true,
          token: localAdultToken,
          usedBackupCode: Boolean(relayed.data.usedBackupCode),
        };
      }
    }

    if (!result.success || !result.token) {
      const failStatus = recordFailedPasswordAttempt(req, lockoutScope);
      if (failStatus.blocked) {
        return NextResponse.json(
          {
            success: false,
            portal,
            locked: true,
            retryAfterSeconds: failStatus.retryAfterSeconds,
            error: failStatus.message,
          },
          {
            status: 429,
            headers: { ...NO_CACHE_HEADERS, 'Retry-After': String(failStatus.retryAfterSeconds) },
          }
        );
      }
      return NextResponse.json(
        { success: false, portal, error: result.error || 'Invalid 2FA code.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    clearLoginIpLockout(req, lockoutScope);

    const response = NextResponse.json(
      {
        success: true,
        portal,
        token: result.token,
        usedBackupCode: result.usedBackupCode,
        message:
          portal === 'adult'
            ? 'Adult 18+ Admin Portal session authenticated successfully.'
            : 'Admin session authenticated successfully.',
      },
      { headers: NO_CACHE_HEADERS }
    );

    const cookieOpts = getAdminCookieOptions(req);
    const cookieName = getAdminCookieName(portal);
    response.cookies.set(cookieName, result.token, cookieOpts);
    if (portal === 'main') {
      response.cookies.set('nexus_admin_session', result.token, cookieOpts);
    }

    return response;
  } catch (error: any) {
    console.error('[Admin Auth Verify-2FA Error]', error);
    return NextResponse.json(
      { success: false, portal, error: '2FA verification failed.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
