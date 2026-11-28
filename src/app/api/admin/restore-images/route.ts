import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin, logAdminAction, ADMIN_EMAIL } from '@/src/lib/admin-auth';
import { getGroups, getGroupBySlug, clearGroupsDalCache } from '@/src/lib/groups-dal';
import { clearGroupsFromRam } from '@/src/lib/groups-store';
import { buildR2LookupIndex, R2LookupIndex } from '@/src/lib/r2';
import { restoreSingleGroupImage, RestoreGroupImageResult } from '@/src/lib/restore-group-image';
import { Group } from '@/src/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function processInChunks<T, R>(
  items: T[],
  chunkSize: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const settled = await Promise.all(chunk.map(worker));
    results.push(...settled);
  }
  return results;
}

function summarizeResults(results: RestoreGroupImageResult[]) {
  let okCdn = 0;
  let restoredR2 = 0;
  let restoredLive = 0;
  let fallbackApplied = 0;
  let failed = 0;

  for (const r of results) {
    if (r.outcome === 'ok_cdn') okCdn++;
    else if (r.outcome === 'restored_r2') restoredR2++;
    else if (r.outcome === 'restored_live') restoredLive++;
    else if (r.outcome === 'fallback_applied' || r.outcome === 'skipped_adult') fallbackApplied++;
    else failed++;
  }

  return { okCdn, restoredR2, restoredLive, fallbackApplied, failed };
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    let body: any = {};
    try {
      body = await req.json();
    } catch {}

    const mode: 'single' | 'selected' | 'all_batch' = body.mode || (body.groupId ? 'single' : 'all_batch');
    const skipRescrape = Boolean(body.skipRescrape);
    const r2Index: R2LookupIndex | null = await buildR2LookupIndex().catch(() => null);

    let targetGroups: Group[] = [];
    let totalGroups = 0;
    let totalPages = 1;
    let currentPage = 1;
    let hasMore = false;

    if (mode === 'single') {
      const groupId = String(body.groupId || body.id || body.slug || '').trim();
      if (!groupId) {
        return NextResponse.json({ success: false, error: 'Missing groupId parameter.' }, { status: 400 });
      }
      const group = await getGroupBySlug(groupId);
      if (!group) {
        return NextResponse.json({ success: false, error: `Group "${groupId}" not found.` }, { status: 404 });
      }
      targetGroups = [group];
      totalGroups = 1;
    } else if (mode === 'selected') {
      const groupIds: string[] = Array.isArray(body.groupIds)
        ? body.groupIds.map((id: any) => String(id).trim()).filter(Boolean)
        : [];
      if (groupIds.length === 0) {
        return NextResponse.json({ success: false, error: 'No groupIds provided.' }, { status: 400 });
      }
      const loaded = await processInChunks(groupIds, 10, (id) => getGroupBySlug(id));
      targetGroups = loaded.filter((g): g is Group => Boolean(g));
      totalGroups = targetGroups.length;
    } else {
      currentPage = Math.max(1, Number(body.page) || 1);
      const batchSize = Math.max(1, Math.min(50, Number(body.batchSize) || 25));
      const paginated = await getGroups({
        page: currentPage,
        pageSize: batchSize,
        status: 'all',
        cardFieldsOnly: false,
      });
      targetGroups = paginated.groups || [];
      totalGroups = paginated.total || targetGroups.length;
      totalPages = paginated.totalPages || 1;
      hasMore = currentPage < totalPages;
    }

    const results = await processInChunks<Group, RestoreGroupImageResult>(
      targetGroups,
      5,
      async (group): Promise<RestoreGroupImageResult> => {
        try {
          return await restoreSingleGroupImage(group, { r2Index, skipRescrape });
        } catch (err: any) {
          return {
            groupId: group.id,
            title: group.title,
            outcome: 'failed',
            imageUrl: group.imageUrl || '',
            bannerUrl: group.bannerUrl || '',
            updated: false,
            source: 'error',
            message: err?.message || 'Restore failed',
          };
        }
      }
    );

    const summary = summarizeResults(results);
    const anyUpdated = results.some((r) => r.updated);

    if (anyUpdated) {
      try {
        clearGroupsFromRam();
        clearGroupsDalCache();
        revalidatePath('/', 'layout');
        revalidatePath('/');
      } catch {}
    }

    logAdminAction(
      ADMIN_EMAIL || 'admin',
      mode === 'all_batch' ? 'RESTORE_ALL_GROUP_IMAGES_BATCH' : 'RESTORE_GROUP_IMAGES',
      'group',
      mode === 'single' ? targetGroups[0]?.id || 'single' : `${mode}:${targetGroups.length}`,
      { mode, page: currentPage, ...summary },
      req
    );

    const updatedGroups = results
      .map((r) => r.updatedGroup)
      .filter((g): g is Group => Boolean(g));

    return NextResponse.json({
      success: true,
      mode,
      page: currentPage,
      totalPages,
      totalGroups,
      processedCount: results.length,
      hasMore,
      nextPage: hasMore ? currentPage + 1 : null,
      r2IndexedObjects: r2Index?.totalObjects ?? null,
      ...summary,
      updatedGroup: updatedGroups[0] || null,
      updatedGroups,
      results: results.map(({ updatedGroup: _omit, ...rest }) => rest),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to restore group images.' },
      { status: 500 }
    );
  }
}
