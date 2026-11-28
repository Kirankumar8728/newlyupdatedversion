import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/src/lib/admin-auth';
import {
  getSeoSettings,
  updateSeoSettings,
  resetSeoSettings,
  getDefaultSeoSettings,
  SeoSettings,
} from '@/src/lib/seo-settings';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';

export const dynamic = 'force-dynamic';

function revalidateSeoRoutes(): void {
  const paths = [
    '/',
    '/whatsapp-groups',
    '/telegram-channels',
    '/discord-servers',
    '/facebook-groups',
    '/instagram-groups',
    '/reddit-communities',
    '/signal-groups',
    '/snapchat-groups',
    '/categories',
    '/tags',
    '/blog',
    '/explore',
  ];

  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Ignore non-fatal revalidation warnings during dev/build
    }
  }
  try {
    revalidatePath('/group/[slug]', 'page');
    revalidatePath('/tag/[slug]', 'page');
    revalidatePath('/categories/[slug]', 'page');
    revalidatePath('/country/[slug]', 'page');
    revalidatePath('/language/[slug]', 'page');
    revalidatePath('/explore/[combination]', 'page');
    revalidatePath('/blog/[slug]', 'page');
    revalidatePath('/community/[slug]', 'page');
    revalidatePath('/server/[slug]', 'page');
    revalidatePath('/bot/[slug]', 'page');
  } catch {
    // Ignore non-fatal revalidation warnings
  }
}

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const settings = getSeoSettings();
    const defaults = getDefaultSeoSettings();
    return NextResponse.json(
      {
        success: true,
        settings,
        defaults,
      },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load SEO settings.' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handleUpdate(req);
}

async function handleUpdate(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const body = await req.json();

    if (body?.reset === true) {
      const reset = resetSeoSettings('admin');
      revalidateSeoRoutes();
      return NextResponse.json(
        {
          success: true,
          settings: reset,
          message: 'All SEO settings and title templates have been reset to recommended defaults.',
        },
        { headers: REALTIME_NO_CACHE_HEADERS }
      );
    }

    const allowedKeys: Array<keyof SeoSettings> = [
      'siteName',
      'titleSeparator',
      'defaultOgImage',
      'defaultKeywords',
      'robotsIndexSite',
      'exploreMinIndexCount',
      'googleSiteVerification',
      'bingSiteVerification',
      'twitterHandle',
      'homeTitle',
      'homeDescription',
      'groupTitleTemplate',
      'groupDescriptionTemplate',
      'tagTitleTemplate',
      'tagDescriptionTemplate',
      'categoryTitleTemplate',
      'categoryDescriptionTemplate',
      'platformTitleTemplate',
      'platformDescriptionTemplate',
      'countryTitleTemplate',
      'countryDescriptionTemplate',
      'languageTitleTemplate',
      'languageDescriptionTemplate',
      'exploreTitleTemplate',
      'exploreDescriptionTemplate',
      'blogTitleTemplate',
      'blogDescriptionTemplate',
    ];

    const partial: Partial<SeoSettings> = {};
    for (const key of allowedKeys) {
      if (body && body[key] !== undefined) {
        (partial as any)[key] = body[key];
      }
    }

    if (Object.keys(partial).length === 0) {
      return NextResponse.json(
        { success: false, error: 'No valid SEO settings provided.' },
        { status: 400, headers: REALTIME_NO_CACHE_HEADERS }
      );
    }

    const updated = updateSeoSettings(partial, 'admin');
    revalidateSeoRoutes();

    return NextResponse.json(
      {
        success: true,
        settings: updated,
        message: 'SEO settings & title templates saved and live across pages.',
      },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update SEO settings.' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}
