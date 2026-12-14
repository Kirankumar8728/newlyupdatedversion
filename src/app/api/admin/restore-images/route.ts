import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin, logAdminAction, ADMIN_EMAIL } from '@/src/lib/admin-auth';
import { getGroups, getGroupBySlug, clearGroupsDalCache } from '@/src/lib/groups-dal';
import { clearGroupsFromRam, getGroupsDatabase } from '@/src/lib/groups-store';
import { buildCdnLookupIndex, CdnLookupIndex, CDN_PUBLIC_DOMAIN } from '@/src/lib/r2';
import {
  restoreSingleGroupImage,
  RestoreGroupImageResult,
  isCdnUrl,
  isLegacyCloudflareUrl,
  isLocalCdnFilePresent,
} from '@/src/lib/restore-group-image';
import { isAdultGroup } from '@/src/utils/helpers';
import { Group } from '@/src/types';
import { listBlogPosts, updateBlogPost } from '@/src/lib/blog-dal';
import { uploadToCdn } from '@/src/lib/r2';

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

function isOldCloudflareOrUnmigratedCdnGroup(g: Group): boolean {
  const img = (g.imageUrl || '').trim();
  const banner = (g.bannerUrl || '').trim();
  if (isLegacyCloudflareUrl(img) || isLegacyCloudflareUrl(banner)) {
    return true;
  }
  if (isCdnUrl(img) && !isLocalCdnFilePresent(img)) {
    return true;
  }
  if (isCdnUrl(banner) && !isLocalCdnFilePresent(banner)) {
    return true;
  }
  return false;
}

/**
 * GET /api/admin/restore-images
 * Audits all groups in the current portal (main or adult) to identify:
 * - Old Cloudflare R2 URLs (.r2.dev, r2.cloudflarestorage.com, imagedelivery.net)
 * - Old Cloudflare-uploaded cdn.grouplinks.app URLs whose files are not yet saved on local cdn.grouplinks.app disk
 * - Verified local cdn.grouplinks.app disk images
 * - External HTTP images & SVG fallbacks
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    const isAdultPortal = auth.portal === 'adult';
    const allGroups = getGroupsDatabase().filter((g) => {
      if (!g) return false;
      const adult = isAdultGroup(g);
      return isAdultPortal ? adult : !adult;
    });

    const cdnIndex = await buildCdnLookupIndex().catch(() => null);

    let localCdnOk = 0;
    let oldCloudflareCdnMissing = 0;
    let legacyR2Urls = 0;
    let externalHttp = 0;
    let fallbackSvg = 0;
    const sampleAffected: Array<{ id: string; title: string; platform: string; imageUrl: string }> = [];

    for (const g of allGroups) {
      const img = (g.imageUrl || '').trim();
      const banner = (g.bannerUrl || '').trim();
      const hasLegacyCf = isLegacyCloudflareUrl(img) || isLegacyCloudflareUrl(banner);
      const missingImgCdn = isCdnUrl(img) && !isLocalCdnFilePresent(img);
      const missingBannerCdn = isCdnUrl(banner) && !isLocalCdnFilePresent(banner);

      if (hasLegacyCf) {
        legacyR2Urls++;
        oldCloudflareCdnMissing++;
        if (sampleAffected.length < 10) {
          sampleAffected.push({ id: g.id, title: g.title, platform: g.platform, imageUrl: img || banner });
        }
      } else if (missingImgCdn || missingBannerCdn) {
        oldCloudflareCdnMissing++;
        if (sampleAffected.length < 10) {
          sampleAffected.push({ id: g.id, title: g.title, platform: g.platform, imageUrl: missingImgCdn ? img : banner });
        }
      } else if (isCdnUrl(img) && isLocalCdnFilePresent(img)) {
        localCdnOk++;
      } else if (!img || img.startsWith('data:')) {
        fallbackSvg++;
      } else if (img.startsWith('http://') || img.startsWith('https://')) {
        externalHttp++;
      } else {
        fallbackSvg++;
      }
    }

    // Also audit blog post cover images for old Cloudflare R2 / un-migrated CDN links
    let oldBlogCdnMissing = 0;
    let totalBlogPosts = 0;
    try {
      const blogPosts = await listBlogPosts({ status: 'all', domainScope: auth.portal });
      totalBlogPosts = blogPosts.length;
      for (const post of blogPosts) {
        const cover = (post.coverImage || '').trim();
        if (isLegacyCloudflareUrl(cover) || (isCdnUrl(cover) && !isLocalCdnFilePresent(cover))) {
          oldBlogCdnMissing++;
        }
      }
    } catch {}

    return NextResponse.json(
      {
        success: true,
        portal: auth.portal,
        cdnDomain: CDN_PUBLIC_DOMAIN,
        totalGroups: allGroups.length,
        totalBlogPosts,
        localCdnFilesCount: cdnIndex?.totalObjects ?? 0,
        localCdnOk,
        oldCloudflareCdnMissing,
        oldBlogCdnMissing,
        legacyR2Urls,
        externalHttp,
        fallbackSvg,
        sampleAffected,
      },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to audit CDN images.' },
      { status: 500 }
    );
  }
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

    const mode: 'single' | 'selected' | 'all_batch' | 'old_cdn_batch' =
      body.mode || (body.groupId ? 'single' : 'all_batch');
    const skipRescrape = Boolean(body.skipRescrape);
    const cdnIndex: CdnLookupIndex | null = await buildCdnLookupIndex().catch(() => null);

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
    } else if (mode === 'old_cdn_batch') {
      const isAdultPortal = auth.portal === 'adult';
      const batchSize = Math.max(1, Math.min(40, Number(body.batchSize) || 20));
      const affected = getGroupsDatabase().filter((g) => {
        if (!g) return false;
        const adult = isAdultGroup(g);
        if (isAdultPortal ? !adult : adult) return false;
        return isOldCloudflareOrUnmigratedCdnGroup(g);
      });
      totalGroups = affected.length;
      targetGroups = affected.slice(0, batchSize);
      totalPages = Math.max(1, Math.ceil(totalGroups / batchSize));
      currentPage = 1;
      hasMore = affected.length > batchSize;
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
          return await restoreSingleGroupImage(group, { r2Index: cdnIndex, skipRescrape });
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
      mode === 'old_cdn_batch'
        ? 'MIGRATE_OLD_CLOUDFLARE_CDN_BATCH'
        : mode === 'all_batch'
        ? 'RESTORE_ALL_GROUP_IMAGES_BATCH'
        : 'RESTORE_GROUP_IMAGES',
      'group',
      mode === 'single' ? targetGroups[0]?.id || 'single' : `${mode}:${targetGroups.length}`,
      { mode, page: currentPage, ...summary },
      req
    );

    // If running old_cdn_batch, also migrate any blog post cover images pointing to old Cloudflare / un-migrated CDN links
    let blogMigratedCount = 0;
    if (mode === 'old_cdn_batch') {
      try {
        const blogPosts = await listBlogPosts({ status: 'all', domainScope: auth.portal });
        for (const post of blogPosts) {
          const cover = (post.coverImage || '').trim();
          const needsMigration =
            isLegacyCloudflareUrl(cover) || (isCdnUrl(cover) && !isLocalCdnFilePresent(cover));
          if (!needsMigration) continue;

          let nextCover = '';
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4500);
            const res = await fetch(cover, { signal: controller.signal });
            clearTimeout(timer);
            if (res.ok) {
              const buf = Buffer.from(await res.arrayBuffer());
              if (buf.length > 150 && buf.length < 10 * 1024 * 1024) {
                const parsed = new URL(cover);
                const key = isCdnUrl(cover)
                  ? parsed.pathname.replace(/^\/+/, '')
                  : `blog/${post.slug || post.id}-cover.webp`;
                nextCover = await uploadToCdn(key, buf);
              }
            }
          } catch {}

          await updateBlogPost(post.id, { coverImage: nextCover || '' }).catch(() => {});
          blogMigratedCount++;
        }
      } catch {}
    }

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
      blogMigratedCount,
      hasMore,
      nextPage: mode === 'old_cdn_batch' ? 1 : hasMore ? currentPage + 1 : null,
      cdnIndexedObjects: cdnIndex?.totalObjects ?? null,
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
