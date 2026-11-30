import { NextRequest, NextResponse } from 'next/server';
import { getAdminPortalScope, getAdminCookieName, getAdminCookieOptions } from '@/src/lib/admin-auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const portal = getAdminPortalScope(req);
  const cookieName = getAdminCookieName(portal);
  const baseOpts = getAdminCookieOptions(req);

  const response = NextResponse.json(
    {
      success: true,
      portal,
      message: 'Admin session terminated.',
    },
    {
      headers: {
        'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
      },
    }
  );

  response.cookies.set(cookieName, '', { ...baseOpts, maxAge: 0 });
  if (portal === 'main') {
    response.cookies.set('nexus_admin_session', '', { ...baseOpts, maxAge: 0 });
  }

  return response;
}
