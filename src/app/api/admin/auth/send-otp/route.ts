import { NextRequest, NextResponse } from 'next/server';
import { sendAdminLoginOtpServer } from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';
import { checkLoginIpLockout } from '@/src/lib/login-lockout';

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

  // Rate limit: 5 requests per 5 minutes per IP
  const rateLimit = checkRateLimit(req, {
    keyPrefix: 'admin_send_otp',
    limit: 5,
    windowMs: 5 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.retryAfterSeconds, 'Too many OTP requests. Please wait before requesting another code.');
  }

  try {
    const result = await sendAdminLoginOtpServer();
    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error || 'Failed to dispatch email verification code.',
          hint: result.message || undefined,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: result.message,
      provider: result.provider,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Error dispatching OTP.' },
      { status: 500 }
    );
  }
}
