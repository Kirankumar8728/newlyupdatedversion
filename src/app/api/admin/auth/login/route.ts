import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminPrimaryCredentialsServer, sendAdminLoginOtpServer, ADMIN_TOTP_SECRET, ADMIN_EMAIL } from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';
import { checkLoginIpLockout, recordFailedPasswordAttempt, clearLoginIpLockout } from '@/src/lib/login-lockout';

export async function POST(req: NextRequest) {
  // 1. Check 2-hour IP lockout after >3 wrong password attempts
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
    keyPrefix: 'admin_login_primary',
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many login attempts. Please wait before trying again.');
  }

  try {
    const body = await req.json();
    const { usernameOrEmail, password } = body;

    if (!usernameOrEmail || !password) {
      return NextResponse.json(
        { success: false, error: 'Username/Email and password are required.' },
        { status: 400 }
      );
    }

    const result = verifyAdminPrimaryCredentialsServer(usernameOrEmail, password);
    if (!result.success) {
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
        {
          success: false,
          error: `${result.error || 'Invalid credentials.'} (${failStatus.attemptsRemainingBeforeBlock} attempt${failStatus.attemptsRemainingBeforeBlock === 1 ? '' : 's'} remaining before 2-hour IP block)`,
        },
        { status: 401 }
      );
    }

    // Valid password clears IP failure counter
    clearLoginIpLockout(req, 'admin');

    // Default to email_otp if Google Authenticator TOTP is not configured
    const twoFactorMethod = ADMIN_TOTP_SECRET ? 'authenticator' : 'email_otp';

    let otpDispatched = false;
    let dispatchMsg = '';
    if (twoFactorMethod === 'email_otp') {
      const otpSendResult = await sendAdminLoginOtpServer();
      if (!otpSendResult.success) {
        return NextResponse.json(
          {
            success: false,
            error: otpSendResult.error || 'Could not send 2FA verification email.',
            hint: otpSendResult.message || undefined,
          },
          { status: 502 }
        );
      }
      otpDispatched = true;
      dispatchMsg = otpSendResult.message;
    }

    return NextResponse.json({
      success: true,
      requires2FA: result.requires2FA,
      twoFactorMethod,
      otpDispatched,
      message: dispatchMsg || (twoFactorMethod === 'email_otp' 
        ? `Primary credentials verified. A 6-digit verification code has been sent to ${ADMIN_EMAIL}.`
        : 'Primary credentials verified. Please enter 2FA verification code.'),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Authentication failed.' },
      { status: 500 }
    );
  }
}
