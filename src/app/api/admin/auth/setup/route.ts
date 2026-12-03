import { NextRequest, NextResponse } from 'next/server';
import {
  needsAdminSetupServer,
  claimAdminSetupServer,
  getAdminPortalScope,
  getAdminCookieName,
  getAdminCookieOptions,
} from '@/src/lib/admin-auth';
import { checkRateLimit, rateLimitResponse } from '@/src/lib/rate-limit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
};

export async function GET(req: NextRequest) {
  const portal = getAdminPortalScope(req);
  const needsSetup = needsAdminSetupServer(portal);
  return NextResponse.json(
    {
      success: true,
      portal,
      needsSetup,
    },
    { headers: NO_CACHE_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  const portal = getAdminPortalScope(req);
  const rateLimit = checkRateLimit(req, {
    keyPrefix: `admin_setup_${portal}`,
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(
      rateLimit.retryAfterSeconds,
      'Too many setup attempts. Please wait before trying again.'
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { email, password } = body || {};

    const result = claimAdminSetupServer(email, password, portal);
    if (!result.success || !result.token) {
      return NextResponse.json(
        { success: false, portal, error: result.error || 'Setup failed.' },
        { status: result.error?.includes('already') ? 403 : 400, headers: NO_CACHE_HEADERS }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        portal,
        token: result.token,
        message: 'Administrator account configured for this portal.',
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
  } catch (error) {
    console.error('[Admin Auth Setup Error]', error);
    return NextResponse.json(
      { success: false, portal, error: 'Failed to initialize administrator setup.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
