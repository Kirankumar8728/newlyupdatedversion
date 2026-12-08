import { NextRequest, NextResponse } from 'next/server';
import {
  verifyAdminPrimaryCredentialsServer,
  sendAdminLoginOtpServer,
  getAdminPortalScope,
  getPortalAdminConfig,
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
  const portalCfg = getPortalAdminConfig(portal);

  // 1. Check 2-hour IP lockout after >3 wrong password attempts (isolated per portal)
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
    keyPrefix: `admin_login_primary_${portal}`,
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many login attempts. Please wait before trying again.');
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { usernameOrEmail, password } = body || {};

    if (!usernameOrEmail || !password) {
      return NextResponse.json(
        { success: false, portal, error: 'Username/Email and password are required.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    const result = verifyAdminPrimaryCredentialsServer(usernameOrEmail, password, portal);
    if (!result.success) {
      // If adult subdomain lacks local admin credentials, relay primary verification + OTP dispatch to main domain grouplinks.app
      if (portal === 'adult' && result.error?.toLowerCase().includes('not configured')) {
        const relayed = await relayAdultAdminAuthToMainDomain('/api/admin/auth/login', { usernameOrEmail, password }, req);
        if (relayed && relayed.data?.success) {
          clearLoginIpLockout(req, lockoutScope);
          return NextResponse.json(
            { ...relayed.data, portal: 'adult' },
            { headers: NO_CACHE_HEADERS }
          );
        }
      }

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
        {
          success: false,
          portal,
          error: `${result.error || 'Invalid credentials.'} (${failStatus.attemptsRemainingBeforeBlock} attempt${failStatus.attemptsRemainingBeforeBlock === 1 ? '' : 's'} remaining before 2-hour IP block)`,
        },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    // Valid password clears IP failure counter
    clearLoginIpLockout(req, lockoutScope);

    // Default to email_otp if Google Authenticator TOTP is not configured
    const twoFactorMethod = portalCfg.totpSecret ? 'authenticator' : 'email_otp';

    let otpDispatched = false;
    let dispatchMsg = '';
    if (twoFactorMethod === 'email_otp') {
      const otpSendResult = await sendAdminLoginOtpServer(portal);
      if (!otpSendResult.success && portal === 'adult' && otpSendResult.configMissing) {
        const relayedOtp = await relayAdultAdminAuthToMainDomain('/api/admin/auth/send-otp', { email: usernameOrEmail }, req);
        if (relayedOtp && relayedOtp.data?.success) {
          otpDispatched = true;
          dispatchMsg = relayedOtp.data.message || 'A 6-digit verification code has been dispatched via grouplinks.app SMTP.';
        }
      }

      if (!otpDispatched && !otpSendResult.success) {
        return NextResponse.json(
          {
            success: false,
            portal,
            error: otpSendResult.error || 'Could not send 2FA verification email.',
            hint: otpSendResult.message || undefined,
          },
          { status: otpSendResult.configMissing ? 400 : 422, headers: NO_CACHE_HEADERS }
        );
      }
      if (!otpDispatched) {
        otpDispatched = true;
        dispatchMsg = otpSendResult.message;
      }
    }

    return NextResponse.json(
      {
        success: true,
        portal,
        requires2FA: result.requires2FA,
        twoFactorMethod,
        otpDispatched,
        message:
          dispatchMsg ||
          (twoFactorMethod === 'email_otp'
            ? 'Primary credentials verified. A 6-digit verification code has been sent to the configured administrator email.'
            : 'Primary credentials verified. Please enter 2FA verification code.'),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error('[Admin Auth Login Error]', error);
    return NextResponse.json(
      { success: false, portal, error: 'Authentication failed.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
