import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, getPortalAdminConfig } from '@/src/lib/admin-auth';
import { maskEmail } from '@/src/utils/moderation';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  const portalCfg = getPortalAdminConfig(auth.portal);
  const headers = {
    'Cache-Control': 'private, no-cache, no-store, must-revalidate, max-age=0',
  };

  if (!auth.authorized) {
    return NextResponse.json(
      {
        authenticated: false,
        portal: auth.portal,
      },
      { headers }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      portal: auth.portal,
      adminEmail: portalCfg.email ? maskEmail(portalCfg.email) : undefined,
      adminUsername: portalCfg.username,
    },
    { headers }
  );
}
