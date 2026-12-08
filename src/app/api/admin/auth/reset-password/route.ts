import { NextRequest, NextResponse } from 'next/server';
import {
  requestAdminPasswordResetServer,
  confirmAdminPasswordResetServer,
  createAdminSessionToken,
  getAdminCookieOptions,
  getAdminPortalScope,
  getAdminCookieName,
  relayAdultAdminAuthToMainDomain,
} from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
};

export async function POST(req: NextRequest) {
  const portal = getAdminPortalScope(req);

  // Rate limit: 4 requests per 15 minutes per IP per portal
  const rateLimit = checkRateLimit(req, {
    keyPrefix: `admin_reset_password_${portal}`,
    limit: 4,
    windowMs: 15 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many password reset requests. Please wait before trying again.');
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { action, email, otp, newPassword } = body || {};

    // Action 1: Request reset OTP
    if (action === 'request' || (!otp && !newPassword)) {
      if (!email) {
        return NextResponse.json({ success: false, portal, error: 'Email address is required.' }, { status: 400, headers: NO_CACHE_HEADERS });
      }

      const result = await requestAdminPasswordResetServer(email, portal);
      if (!result.success && portal === 'adult') {
        const relayed = await relayAdultAdminAuthToMainDomain('/api/admin/auth/reset-password', { action: 'request', email }, req);
        if (relayed && relayed.data?.success) {
          return NextResponse.json({ ...relayed.data, portal: 'adult' }, { headers: NO_CACHE_HEADERS });
        }
      }
      if (!result.success) {
        return NextResponse.json({ success: false, portal, error: result.error }, { status: 400, headers: NO_CACHE_HEADERS });
      }

      return NextResponse.json({ success: true, portal, message: result.message }, { headers: NO_CACHE_HEADERS });
    }

    // Action 2: Confirm reset with OTP and set new password
    if (action === 'confirm' || (otp && newPassword)) {
      if (!email || !otp || !newPassword) {
        return NextResponse.json(
          { success: false, portal, error: 'Email, verification code, and new password are required.' },
          { status: 400, headers: NO_CACHE_HEADERS }
        );
      }

      let result = confirmAdminPasswordResetServer(email, otp, newPassword, portal);
      if ((!result.success || !result.token) && portal === 'adult') {
        const relayed = await relayAdultAdminAuthToMainDomain(
          '/api/admin/auth/reset-password',
          { action: 'confirm', email, otp, newPassword },
          req
        );
        if (relayed && relayed.data?.success) {
          result = {
            success: true,
            token: createAdminSessionToken('adult'),
          };
        }
      }

      if (!result.success || !result.token) {
        return NextResponse.json({ success: false, portal, error: result.error || 'Password reset failed.' }, { status: 400, headers: NO_CACHE_HEADERS });
      }

      const response = NextResponse.json(
        {
          success: true,
          portal,
          token: result.token,
          message: 'Password reset successfully. Admin session activated.',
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
    }

    return NextResponse.json({ success: false, portal, error: 'Invalid action specified.' }, { status: 400, headers: NO_CACHE_HEADERS });
  } catch (error: any) {
    console.error('[Admin Auth Reset-Password Error]', error);
    return NextResponse.json({ success: false, portal, error: 'Reset password failed.' }, { status: 500, headers: NO_CACHE_HEADERS });
  }
}
