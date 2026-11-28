import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getGroups, clearGroupsDalCache } from '@/src/lib/groups-dal';
import { clearGroupsFromRam } from '@/src/lib/groups-store';
import { buildR2LookupIndex, isR2CredentialsConfigured, R2_PUBLIC_CDN_DOMAIN } from '@/src/lib/r2';
import { restoreSingleGroupImage } from '@/src/lib/restore-group-image';
import { requireAdmin } from '@/src/lib/admin-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = requireAdmin(request);
  if (!auth.authorized) {
    return auth.response!;
  }

  const { searchParams } = new URL(request.url);
  const limitParam = Math.max(1, Math.min(50, parseInt(searchParams.get('limit') || '25', 10)));
  const offsetParam = Math.max(0, parseInt(searchParams.get('offset') || '0', 10));
  const skipRescrape = searchParams.get('skipRescrape') === 'true';

  const r2Ready = isR2CredentialsConfigured();
  const r2Index = await buildR2LookupIndex().catch(() => null);

  const page = Math.floor(offsetParam / limitParam) + 1;
  const paginated = await getGroups({
    page,
    pageSize: limitParam,
    offset: offsetParam,
    status: 'all',
    cardFieldsOnly: false,
  });

  const batch = paginated.groups || [];
  let alreadyCdnCount = 0;
  let migrated = 0;
  let fallbackCount = 0;
  let failed = 0;

  const details: Array<{
    id: string;
    title: string;
    outcome: string;
    cdnUrl?: string;
    source: string;
    message: string;
  }> = [];

  for (let i = 0; i < batch.length; i += 5) {
    const chunk = batch.slice(i, i + 5);
    const settled = await Promise.all(
      chunk.map((group) => restoreSingleGroupImage(group, { r2Index, skipRescrape }))
    );

    for (const res of settled) {
      if (res.outcome === 'ok_cdn') alreadyCdnCount++;
      else if (res.outcome === 'restored_r2' || res.outcome === 'restored_live') migrated++;
      else if (res.outcome === 'fallback_applied' || res.outcome === 'skipped_adult') fallbackCount++;
      else failed++;

      details.push({
        id: res.groupId,
        title: res.title,
        outcome: res.outcome,
        cdnUrl: res.imageUrl,
        source: res.source,
        message: res.message,
      });
    }
  }

  try {
    clearGroupsFromRam();
    clearGroupsDalCache();
    revalidatePath('/', 'layout');
    revalidatePath('/');
  } catch {}

  const remaining = Math.max(0, (paginated.total || 0) - (offsetParam + batch.length));

  return NextResponse.json(
    {
      success: true,
      r2Configured: r2Ready,
      cdnDomain: R2_PUBLIC_CDN_DOMAIN,
      r2IndexedObjects: r2Index?.totalObjects ?? null,
      totalGroups: paginated.total || batch.length,
      alreadyCdn: alreadyCdnCount,
      batchOffset: offsetParam,
      batchLimit: limitParam,
      batchProcessed: batch.length,
      migrated,
      fallbackCount,
      failed,
      remaining,
      details,
    },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
      },
    }
  );
}
