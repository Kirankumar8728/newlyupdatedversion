import { NextRequest, NextResponse } from 'next/server';
import { verifyAdmin2FAServer, getAdminCookieOptions } from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';
import { checkLoginIpLockout, recordFailedPasswordAttempt, clearLoginIpLockout } from '@/src/lib/login-lockout';

export async function POST(req: NextRequest) {
  const ipLock = checkLoginIpLockout(req, 'admin');
  if (ipLock.blocked) {
    return NextResponse.json(
      {
        success: false,
        locked: true,
        retryAfterSeconds: ipLock.retryAfterSeconds,
        error: ipLock.message,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(ipLock.retryAfterSeconds) },
      }
    );
  }

  // Rate limit: 10 attempts per 15 minutes per IP
  const rateLimit = checkRateLimit(req, {
    keyPrefix: 'admin_login_2fa',
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many 2FA verification attempts. Please wait before trying again.');
  }

  try {
    const body = await req.json();
    const { code } = body;

    if (!code) {
      return NextResponse.json(
        { success: false, error: 'Verification code is required.' },
        { status: 400 }
      );
    }

    const result = verifyAdmin2FAServer(code);
    if (!result.success || !result.token) {
      const failStatus = recordFailedPasswordAttempt(req, 'admin');
      if (failStatus.blocked) {
        return NextResponse.json(
          {
            success: false,
            locked: true,
            retryAfterSeconds: failStatus.retryAfterSeconds,
            error: failStatus.message,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(failStatus.retryAfterSeconds) },
          }
        );
      }
      return NextResponse.json(
        { success: false, error: result.error || 'Invalid 2FA code.' },
        { status: 401 }
      );
    }

    clearLoginIpLockout(req, 'admin');

    const response = NextResponse.json({
      success: true,
      token: result.token,
      usedBackupCode: result.usedBackupCode,
      message: 'Admin session authenticated successfully.',
    });

    const cookieOpts = getAdminCookieOptions(req);
    response.cookies.set('gl_admin_session', result.token, cookieOpts);
    response.cookies.set('nexus_admin_session', result.token, cookieOpts);

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || '2FA verification failed.' },
      { status: 500 }
    );
  }
}
