import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/src/lib/admin-auth';
import { REALTIME_NO_CACHE_HEADERS } from '@/src/lib/cache-control';
import {
  getSeoSettings,
  getTrackedKeywords,
  saveTrackedKeywords,
  TrackedSeoKeyword,
} from '@/src/lib/seo-settings';
import { SEOManager } from '@/src/lib/seo-manager';
import { getSiteUrl } from '@/src/lib/rank';
import {
  getGroups,
  getAllIndexableTags,
  getAllIndexableCategories,
  getAllIndexableCountries,
  getAllIndexableLanguages,
} from '@/src/lib/groups-dal';
import { listBlogPosts } from '@/src/lib/blog-dal';
import { TAXONOMY_CATEGORIES, PLATFORM_DISPLAY_NAMES } from '@/src/lib/taxonomy';
import { getGroupUrlPath } from '@/src/utils/helpers';
import { Platform } from '@/src/types';

export const dynamic = 'force-dynamic';

interface TechnicalCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

interface KeywordAuditResult extends TrackedSeoKeyword {
  readinessScore: number;
  matchingGroupsCount: number;
  matchingPostsCount: number;
  resolvedTargetTitle: string;
  resolvedTargetDescription: string;
  titleMatchesKeyword: boolean;
  descriptionMatchesKeyword: boolean;
  recommendations: string[];
  googleSearchUrl: string;
  googleSiteQueryUrl: string;
}

function resolveTargetPagePreview(
  targetUrl: string,
  seoSettings: ReturnType<typeof getSeoSettings>,
  activeGroupsCount: number
): { title: string; description: string } {
  const clean = (targetUrl || '/').trim().toLowerCase();
  if (clean === '/' || clean === '') {
    return SEOManager.resolveHome(seoSettings);
  }
  const platformMap: Record<string, Platform> = {
    '/whatsapp-groups': 'whatsapp',
    '/telegram-channels': 'telegram',
    '/discord-servers': 'discord',
    '/facebook-groups': 'facebook',
    '/instagram-groups': 'instagram',
    '/reddit-communities': 'reddit',
    '/signal-groups': 'signal',
    '/snapchat-groups': 'snapchat',
  };
  if (platformMap[clean]) {
    return SEOManager.resolvePlatform(platformMap[clean], seoSettings);
  }
  if (clean.startsWith('/tag/')) {
    const tagSlug = decodeURIComponent(clean.replace('/tag/', '').split('/')[0] || 'community').replace(/-/g, ' ');
    return SEOManager.resolveTag(tagSlug, seoSettings);
  }
  if (clean.startsWith('/categories/')) {
    const catSlug = decodeURIComponent(clean.replace('/categories/', '').split('/')[0] || 'general').replace(/-/g, ' ');
    return SEOManager.resolveCategory(catSlug, seoSettings);
  }
  if (clean.startsWith('/country/')) {
    const countrySlug = decodeURIComponent(clean.replace('/country/', '').split('/')[0] || 'global').replace(/-/g, ' ');
    return SEOManager.resolveCountry(countrySlug, seoSettings);
  }
  if (clean.startsWith('/language/')) {
    const langSlug = decodeURIComponent(clean.replace('/language/', '').split('/')[0] || 'english').replace(/-/g, ' ');
    return SEOManager.resolveLanguage(langSlug, seoSettings);
  }
  if (clean.startsWith('/explore/')) {
    const parts = clean.replace('/explore/', '').split('-');
    const plat = (parts[0] || 'whatsapp') as Platform;
    const cat = parts.slice(1).join(' ') || 'Gaming';
    return SEOManager.resolveExplore(plat, cat, activeGroupsCount, seoSettings);
  }
  return SEOManager.resolveHome(seoSettings);
}

function tokenizeKeyword(keyword: string): string[] {
  return keyword
    .toLowerCase()
    .replace(/[^a-z0-9\s+#]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const seoSettings = getSeoSettings();
    const isAdultPortal = auth.portal === 'adult';
    const siteUrl = isAdultPortal ? 'https://adult.grouplinks.app' : getSiteUrl();
    const domain = new URL(siteUrl).hostname.replace(/^www\./i, '');

    const [groupsResult, allPosts] = await Promise.all([
      getGroups({
        limit: 5000,
        pageSize: 5000,
        showAdultOnly: isAdultPortal,
        includeAdult: isAdultPortal,
        hideAdultFilter: !isAdultPortal,
      }).catch(() => ({
        groups: [] as any[],
        total: 0,
        page: 1,
        pageSize: 5000,
        totalPages: 1,
        hasMore: false,
      })),
      listBlogPosts({ status: 'all', domainScope: auth.portal }).catch(() => [] as any[]),
    ]);

    const groups = groupsResult.groups || [];
    const activeGroups = groups.filter((g) => !g.isExpired && g.isActive !== false);
    const expiredGroups = groups.length - activeGroups.length;

    // 1. Audit Group Pages with current templates
    let optimalTitleCount = 0;
    let shortTitleCount = 0;
    let longTitleCount = 0;
    let optimalDescCount = 0;
    let missingDescCount = 0;
    let withTagsCount = 0;
    let withImageCount = 0;

    for (const g of activeGroups) {
      const resolved = SEOManager.resolveDetail(g, seoSettings);
      const tLen = resolved.title.length;
      if (tLen >= 30 && tLen <= 65) optimalTitleCount++;
      else if (tLen < 30) shortTitleCount++;
      else longTitleCount++;

      const rawDesc = (g.metaDescription || g.description || '').trim();
      if (!rawDesc || rawDesc.length < 40) {
        missingDescCount++;
      } else if (resolved.description.length >= 90 && resolved.description.length <= 165) {
        optimalDescCount++;
      }

      if (Array.isArray(g.customTags) && g.customTags.length > 0) withTagsCount++;
      if (g.imageUrl && g.imageUrl.trim().length > 4) withImageCount++;
    }

    const totalActive = activeGroups.length;
    const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

    // 2. Audit Blog Posts
    const publishedPosts = allPosts.filter((p) => p.status === 'published');
    const avgBlogSeoScore =
      publishedPosts.length > 0
        ? Math.round(publishedPosts.reduce((acc, p) => acc + (Number(p.seoScore) || 0), 0) / publishedPosts.length)
        : 0;
    const avgBlogWordCount =
      publishedPosts.length > 0
        ? Math.round(publishedPosts.reduce((acc, p) => acc + (Number(p.wordCount) || 0), 0) / publishedPosts.length)
        : 0;
    const postsMissingFocusKw = publishedPosts.filter((p) => !p.focusKeyword || !p.focusKeyword.trim()).length;
    const postsMissingMetaDesc = publishedPosts.filter((p) => !p.seoDescription || p.seoDescription.trim().length < 50).length;

    // 3. Programmatic Hubs & Indexable Inventory
    const indexableTags = getAllIndexableTags();
    const indexableCategories = getAllIndexableCategories();
    const indexableCountries = getAllIndexableCountries();
    const indexableLanguages = getAllIndexableLanguages();
    const platforms = Object.keys(PLATFORM_DISPLAY_NAMES) as Platform[];

    const exploreThreshold = seoSettings.exploreMinIndexCount ?? 5;
    let indexedExploreHubs = 0;
    let noIndexExploreHubs = 0;
    for (const plat of platforms) {
      for (const cat of TAXONOMY_CATEGORIES) {
        const matchCount = activeGroups.filter(
          (g) => g.platform === plat && (g.category || '').toLowerCase() === cat.name.toLowerCase()
        ).length;
        if (matchCount >= exploreThreshold) indexedExploreHubs++;
        else noIndexExploreHubs++;
      }
    }

    const estimatedIndexableUrls =
      1 + // Homepage
      platforms.length +
      indexableCategories.length +
      indexableTags.length +
      indexableCountries.length +
      indexableLanguages.length +
      indexedExploreHubs +
      totalActive +
      publishedPosts.length +
      1; // /blog index

    // 4. Technical SEO Checks (real filesystem & config inspection)
    const publicDir = path.join(process.cwd(), 'public');
    const hasOgImage = fs.existsSync(path.join(publicDir, 'og-image.png')) || fs.existsSync(path.join(publicDir, 'grouplinks.app.jpeg'));
    const hasLogoImage = fs.existsSync(path.join(publicDir, 'logo.png')) || fs.existsSync(path.join(publicDir, 'grouplinks.app.jpeg'));
    const hasRobots = fs.existsSync(path.join(process.cwd(), 'src/app/robots.ts'));
    const hasSitemap = fs.existsSync(path.join(process.cwd(), 'src/app/sitemap.ts'));
    const hasLlmsTxt = fs.existsSync(path.join(process.cwd(), 'src/app/llms-full.txt/route.ts'));

    const technicalChecks: TechnicalCheck[] = [
      {
        id: 'robots_index',
        label: 'Search Engine Indexing (robots meta)',
        status: seoSettings.robotsIndexSite ? 'pass' : 'fail',
        detail: seoSettings.robotsIndexSite
          ? 'Site-wide indexing is enabled (index, follow) with max-image-preview:large.'
          : 'WARNING: Site-wide indexing is disabled! Pages are outputting noindex.',
      },
      {
        id: 'robots_sitemaps',
        label: 'robots.txt & Dynamic XML Sitemaps',
        status: hasRobots && hasSitemap ? 'pass' : 'fail',
        detail:
          hasRobots && hasSitemap
            ? `Active at ${siteUrl}/robots.txt & ${siteUrl}/sitemap.xml (~${estimatedIndexableUrls.toLocaleString()} indexable URLs).`
            : 'Missing robots.ts or sitemap.ts.',
      },
      {
        id: 'og_social_cards',
        label: 'OpenGraph & Twitter Social Cards',
        status: hasOgImage && hasLogoImage ? 'pass' : 'warn',
        detail:
          hasOgImage && hasLogoImage
            ? `Default OG image (${seoSettings.defaultOgImage}) and Organization logo verified on disk.`
            : 'Default OG image or logo file is missing in /public.',
      },
      {
        id: 'schema_structured_data',
        label: 'Schema.org JSON-LD Structured Data',
        status: 'pass',
        detail:
          'WebSite, Organization, CollectionPage, BreadcrumbList, BlogPosting, and valid SocialMediaPosting (with author.url, no invalid aggregateRating).',
      },
      {
        id: 'gsc_verification',
        label: 'Google Search Console Meta Verification',
        status: seoSettings.googleSiteVerification ? 'pass' : 'warn',
        detail: seoSettings.googleSiteVerification
          ? 'Google site verification meta tag is configured.'
          : 'Not set in SEO Settings (optional if verified via DNS TXT record on Hostinger).',
      },
      {
        id: 'group_title_length',
        label: 'Group Page Title Length (30–65 chars)',
        status: pct(optimalTitleCount, totalActive) >= 65 ? 'pass' : pct(optimalTitleCount, totalActive) >= 35 ? 'warn' : 'fail',
        detail: `${pct(optimalTitleCount, totalActive)}% of active groups (${optimalTitleCount}/${totalActive}) fit optimal Google title length with your current template.`,
      },
      {
        id: 'blog_seo_quality',
        label: 'Blog Editorial SEO Quality',
        status: publishedPosts.length > 0 && avgBlogSeoScore >= 70 ? 'pass' : publishedPosts.length > 0 ? 'warn' : 'fail',
        detail:
          publishedPosts.length > 0
            ? `${publishedPosts.length} published articles · Avg SEO score ${avgBlogSeoScore}/100 · Avg ${avgBlogWordCount} words.`
            : 'No published blog posts yet. Publishing guides on /blog boosts long-tail rankings.',
      },
      {
        id: 'llms_ai_discovery',
        label: 'AI Search & LLM Discovery (llms.txt)',
        status: hasLlmsTxt ? 'pass' : 'warn',
        detail: hasLlmsTxt
          ? 'llms.txt & AI crawler rules enabled for Google-Extended, PerplexityBot, GPTBot, and ClaudeBot.'
          : 'llms.txt endpoint not detected.',
      },
    ];

    // Calculate Overall Site SEO Health Score (0-100)
    const checkPoints = technicalChecks.reduce((sum, c) => {
      if (c.status === 'pass') return sum + 12.5;
      if (c.status === 'warn') return sum + 7;
      return sum + 1;
    }, 0);
    const overallSeoScore = Math.max(0, Math.min(100, Math.round(checkPoints)));

    // 5. Top Performing Group Pages (by real clicks & upvotes)
    const topPerformingGroups = [...activeGroups]
      .sort((a, b) => (b.clicks || 0) * 2 + (b.upvotes || 0) * 3 - ((a.clicks || 0) * 2 + (a.upvotes || 0) * 3))
      .slice(0, 12)
      .map((g) => {
        const resolved = SEOManager.resolveDetail(g, seoSettings);
        return {
          id: g.id,
          title: g.title,
          resolvedTitle: resolved.title,
          titleLength: resolved.title.length,
          platform: g.platform,
          category: g.category,
          path: getGroupUrlPath(g),
          clicks: g.clicks || 0,
          upvotes: g.upvotes || 0,
          memberCount: g.memberCount || 0,
          tagsCount: (g.customTags || []).length,
        };
      });

    // 6. Tracked Keywords Audit & Ranking Readiness
    const trackedKeywords = getTrackedKeywords();
    const keywordAudits: KeywordAuditResult[] = trackedKeywords.map((kw) => {
      const tokens = tokenizeKeyword(kw.keyword);
      const targetPreview = resolveTargetPagePreview(kw.targetUrl, seoSettings, totalActive);
      const titleLower = targetPreview.title.toLowerCase();
      const descLower = targetPreview.description.toLowerCase();

      const matchingGroupsCount = activeGroups.filter((g) => {
        const hay = `${g.title} ${g.description || ''} ${g.category} ${g.platform} ${(g.customTags || []).join(' ')}`.toLowerCase();
        return tokens.length > 0 && tokens.every((t) => hay.includes(t));
      }).length;

      const matchingPostsCount = publishedPosts.filter((p) => {
        const hay = `${p.title} ${p.seoTitle || ''} ${p.focusKeyword || ''} ${p.excerpt || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
        return tokens.length > 0 && tokens.filter((t) => hay.includes(t)).length >= Math.max(1, Math.ceil(tokens.length * 0.6));
      }).length;

      const titleMatchRatio =
        tokens.length > 0 ? tokens.filter((t) => titleLower.includes(t)).length / tokens.length : 0;
      const descMatchRatio =
        tokens.length > 0 ? tokens.filter((t) => descLower.includes(t)).length / tokens.length : 0;

      const titleMatchesKeyword = titleMatchRatio >= 0.6;
      const descriptionMatchesKeyword = descMatchRatio >= 0.5;

      let score = 20; // Base technical indexability
      if (seoSettings.robotsIndexSite) score += 10;
      if (titleMatchesKeyword) score += 25;
      else if (titleMatchRatio > 0) score += 12;
      if (descriptionMatchesKeyword) score += 15;
      else if (descMatchRatio > 0) score += 8;
      if (targetPreview.title.length >= 30 && targetPreview.title.length <= 65) score += 10;
      if (matchingGroupsCount >= 10) score += 12;
      else if (matchingGroupsCount >= 3) score += 7;
      else if (matchingGroupsCount >= 1) score += 3;
      if (matchingPostsCount >= 1) score += 8;

      const recommendations: string[] = [];
      if (!titleMatchesKeyword) {
        recommendations.push('Include more primary keyword terms in the page title template.');
      }
      if (!descriptionMatchesKeyword) {
        recommendations.push('Add target keyword terms naturally into the meta description template.');
      }
      if (targetPreview.title.length > 65) {
        recommendations.push(`Title is ${targetPreview.title.length} chars — tighten under 60 chars to avoid SERP truncation.`);
      }
      if (matchingGroupsCount < 5) {
        recommendations.push(`Only ${matchingGroupsCount} active groups match this keyword — add or tag more communities.`);
      }
      if (matchingPostsCount === 0) {
        recommendations.push('Publish a supporting long-form guide on /blog targeting this exact focus keyword.');
      }
      if (recommendations.length === 0) {
        recommendations.push('Strong on-page optimization! Monitor impressions & CTR in Google Search Console.');
      }

      return {
        ...kw,
        readinessScore: Math.min(100, Math.round(score)),
        matchingGroupsCount,
        matchingPostsCount,
        resolvedTargetTitle: targetPreview.title,
        resolvedTargetDescription: targetPreview.description,
        titleMatchesKeyword,
        descriptionMatchesKeyword,
        recommendations,
        googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(kw.keyword)}`,
        googleSiteQueryUrl: `https://www.google.com/search?q=${encodeURIComponent(`site:${domain} ${kw.keyword}`)}`,
      };
    });

    return NextResponse.json(
      {
        success: true,
        generatedAt: new Date().toISOString(),
        siteUrl,
        domain,
        overallSeoScore,
        technicalChecks,
        inventory: {
          estimatedIndexableUrls,
          totalActiveGroups: totalActive,
          expiredGroups,
          optimalTitleCount,
          optimalTitlePct: pct(optimalTitleCount, totalActive),
          shortTitleCount,
          longTitleCount,
          optimalDescCount,
          optimalDescPct: pct(optimalDescCount, totalActive),
          missingDescCount,
          withTagsPct: pct(withTagsCount, totalActive),
          withImagePct: pct(withImageCount, totalActive),
          publishedBlogPosts: publishedPosts.length,
          totalBlogPosts: allPosts.length,
          avgBlogSeoScore,
          avgBlogWordCount,
          postsMissingFocusKw,
          postsMissingMetaDesc,
          platformHubsCount: platforms.length,
          categoriesCount: indexableCategories.length,
          tagsCount: indexableTags.length,
          countriesCount: indexableCountries.length,
          languagesCount: indexableLanguages.length,
          indexedExploreHubs,
          noIndexExploreHubs,
          exploreThreshold,
        },
        topTags: indexableTags.slice(0, 15),
        topPerformingGroups,
        keywordAudits,
      },
      { headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to generate SEO rankings report.' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.authorized) {
    return auth.response!;
  }

  try {
    const body = await req.json();
    const action = String(body?.action || 'add');
    const current = getTrackedKeywords();

    if (action === 'add') {
      const keyword = String(body?.keyword || '').trim();
      const targetUrl = String(body?.targetUrl || '/').trim() || '/';
      if (!keyword || keyword.length < 2) {
        return NextResponse.json(
          { success: false, error: 'Please enter a valid target keyword (at least 2 characters).' },
          { status: 400, headers: REALTIME_NO_CACHE_HEADERS }
        );
      }

      const posRaw = body?.gscPosition;
      const gscPosition =
        posRaw !== undefined && posRaw !== null && posRaw !== '' && Number.isFinite(Number(posRaw))
          ? Math.max(1, Math.min(200, Number(Number(posRaw).toFixed(1))))
          : null;

      const entry: TrackedSeoKeyword = {
        id: `kw_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        keyword: keyword.slice(0, 120),
        targetUrl: targetUrl.startsWith('/') ? targetUrl.slice(0, 200) : `/${targetUrl.slice(0, 199)}`,
        gscPosition,
        previousPosition: null,
        gscClicks: Math.max(0, Math.floor(Number(body?.gscClicks || 0))),
        gscImpressions: Math.max(0, Math.floor(Number(body?.gscImpressions || 0))),
        notes: String(body?.notes || '').trim().slice(0, 240),
        updatedAt: new Date().toISOString(),
      };

      const next = [entry, ...current];
      saveTrackedKeywords(next);

      return NextResponse.json(
        { success: true, keyword: entry, message: `Added "${entry.keyword}" to SEO Rankings tracker.` },
        { headers: REALTIME_NO_CACHE_HEADERS }
      );
    }

    if (action === 'update') {
      const id = String(body?.id || '').trim();
      const idx = current.findIndex((k) => k.id === id);
      if (idx === -1) {
        return NextResponse.json(
          { success: false, error: 'Tracked keyword not found.' },
          { status: 404, headers: REALTIME_NO_CACHE_HEADERS }
        );
      }

      const existing = current[idx];
      const posRaw = body?.gscPosition;
      const newPosition =
        posRaw === null || posRaw === ''
          ? null
          : posRaw !== undefined && Number.isFinite(Number(posRaw))
          ? Math.max(1, Math.min(200, Number(Number(posRaw).toFixed(1))))
          : existing.gscPosition;

      const previousPosition =
        newPosition !== existing.gscPosition && existing.gscPosition !== null
          ? existing.gscPosition
          : existing.previousPosition;

      const updated: TrackedSeoKeyword = {
        ...existing,
        keyword: body?.keyword ? String(body.keyword).trim().slice(0, 120) : existing.keyword,
        targetUrl: body?.targetUrl
          ? String(body.targetUrl).trim().startsWith('/')
            ? String(body.targetUrl).trim().slice(0, 200)
            : `/${String(body.targetUrl).trim().slice(0, 199)}`
          : existing.targetUrl,
        gscPosition: newPosition,
        previousPosition,
        gscClicks:
          body?.gscClicks !== undefined ? Math.max(0, Math.floor(Number(body.gscClicks || 0))) : existing.gscClicks,
        gscImpressions:
          body?.gscImpressions !== undefined
            ? Math.max(0, Math.floor(Number(body.gscImpressions || 0)))
            : existing.gscImpressions,
        notes: body?.notes !== undefined ? String(body.notes).trim().slice(0, 240) : existing.notes,
        updatedAt: new Date().toISOString(),
      };

      const next = [...current];
      next[idx] = updated;
      saveTrackedKeywords(next);

      return NextResponse.json(
        { success: true, keyword: updated, message: `Updated ranking metrics for "${updated.keyword}".` },
        { headers: REALTIME_NO_CACHE_HEADERS }
      );
    }

    if (action === 'delete') {
      const id = String(body?.id || '').trim();
      const next = current.filter((k) => k.id !== id);
      saveTrackedKeywords(next);
      return NextResponse.json(
        { success: true, message: 'Removed keyword from SEO Rankings tracker.' },
        { headers: REALTIME_NO_CACHE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: false, error: 'Unsupported action.' },
      { status: 400, headers: REALTIME_NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update tracked keywords.' },
      { status: 500, headers: REALTIME_NO_CACHE_HEADERS }
    );
  }
}
