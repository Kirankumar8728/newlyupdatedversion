import { MetadataRoute } from 'next';
import { getSiteUrl } from '@/src/lib/rank';
import { getActiveGroupsForSitemapChunk } from '@/src/lib/groups-dal';
import { getPublishedBlogPosts } from '@/src/lib/blog-dal';
import { getVisibleTaxonomyCategories } from '@/src/lib/taxonomy';
import {
  REGIONS,
  LANGUAGES,
  countryToSlug,
  languageToSlug,
  getGroupUrlPath,
} from '@/src/utils/helpers';

export const dynamic = 'force-dynamic';

const ADULT_TAG_BLOCKLIST = new Set([
  'adult',
  '18+',
  '18',
  'nsfw',
  'porn',
  'xxx',
  'sex',
  'nude',
  'nudes',
  'onlyfans',
  'desibhabhi',
  'hentai',
  'erotic',
  'hookup',
  'camgirls',
]);

/**
 * Native Next.js App Router dynamic XML sitemap (/sitemap.xml).
 * Strictly isolated per domain:
 * - adult.grouplinks.app serves ONLY adult 18+ groups & adult-domain blog posts.
 * - grouplinks.app serves ONLY non-adult groups & main-domain blog posts (100% AdSense family-safe).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { isAdultSubdomainRequest } = await import('@/src/lib/subdomain');
  const isAdultSub = await isAdultSubdomainRequest();
  const baseUrl = isAdultSub
    ? 'https://adult.grouplinks.app'
    : getSiteUrl().replace(/\/+$/, '');
  const now = new Date();

  if (isAdultSub) {
    const entries: MetadataRoute.Sitemap = [
      { url: `${baseUrl}`, lastModified: now, changeFrequency: 'daily', priority: 1.0 },
      { url: `${baseUrl}/active24hours`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
      { url: `${baseUrl}/active7days`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
      { url: `${baseUrl}/blog`, lastModified: now, changeFrequency: 'daily', priority: 0.85 },
    ];
    try {
      const adultGroups = await getActiveGroupsForSitemapChunk(0, 20000);
      for (const group of adultGroups) {
        const canonicalPath = getGroupUrlPath(group as any);
        const lastModDate = group.updatedAt || group.publishedAt || group.createdAt;
        const parsedDate = lastModDate ? new Date(lastModDate) : now;
        entries.push({
          url: `${baseUrl}${canonicalPath}`,
          lastModified: isNaN(parsedDate.getTime()) ? now : parsedDate,
          changeFrequency: group.featured || group.isSticky ? 'daily' : 'weekly',
          priority: group.featured || group.isSticky ? 0.9 : 0.75,
        });
      }
    } catch (err) {
      console.warn('[Sitemap Notice] Adult group lookup fallback:', err);
    }
    try {
      const adultPosts = await getPublishedBlogPosts({ limit: 5000, domainScope: 'adult' });
      for (const post of adultPosts) {
        const parsedDate = post.updatedAt ? new Date(post.updatedAt) : now;
        entries.push({
          url: `${baseUrl}/blog/${post.slug}`,
          lastModified: isNaN(parsedDate.getTime()) ? now : parsedDate,
          changeFrequency: 'weekly',
          priority: 0.8,
        });
      }
    } catch (err) {
      console.warn('[Sitemap Notice] Adult blog lookup fallback:', err);
    }
    return entries;
  }

  // 1. Static Gateways & Platform Hubs (Main Domain Only - AdSense Compliant & E-E-A-T Complete)
  const staticGateways: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/whatsapp-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/telegram-channels`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/telegram-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/discord-servers`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/instagram-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.90,
    },
    {
      url: `${baseUrl}/facebook-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.90,
    },
    {
      url: `${baseUrl}/signal-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/reddit-communities`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/snapchat-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/active24hours`,
      lastModified: now,
      changeFrequency: 'hourly',
      priority: 0.90,
    },
    {
      url: `${baseUrl}/active7days`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.90,
    },
    {
      url: `${baseUrl}/categories`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.90,
    },
    {
      url: `${baseUrl}/countries`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/languages`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/tags`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/leaderboard`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/direct-promoted-groups`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/submit`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.80,
    },
    {
      url: `${baseUrl}/blog`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.90,
    },
    {
      url: `${baseUrl}/about`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.65,
    },
    {
      url: `${baseUrl}/editorial-standards`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.65,
    },
    {
      url: `${baseUrl}/verification`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.65,
    },
    {
      url: `${baseUrl}/safety`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.65,
    },
    {
      url: `${baseUrl}/guidelines`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.60,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.60,
    },
    {
      url: `${baseUrl}/dmca`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.50,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.50,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.50,
    },
  ];

  // 2. Dynamic Category Hubs (Canonical /categories/[slug], strictly excluding Adult 18+ on main domain)
  const categoryEntries: MetadataRoute.Sitemap = getVisibleTaxonomyCategories().map((cat) => ({
    url: `${baseUrl}/categories/${cat.slug}`,
    lastModified: now,
    changeFrequency: 'daily',
    priority: 0.85,
  }));

  // 3. Dynamic Country / Region Hubs
  const countryEntries: MetadataRoute.Sitemap = REGIONS.map((country) => ({
    url: `${baseUrl}/country/${countryToSlug(country)}`,
    lastModified: now,
    changeFrequency: 'daily',
    priority: 0.80,
  }));

  // 4. Dynamic Language Hubs
  const languageEntries: MetadataRoute.Sitemap = LANGUAGES.map((lang) => ({
    url: `${baseUrl}/language/${languageToSlug(lang)}`,
    lastModified: now,
    changeFrequency: 'daily',
    priority: 0.80,
  }));

  // 5. Dynamic Active Groups & Tags (Safe Mode Filtered)
  let groupEntries: MetadataRoute.Sitemap = [];
  let tagEntries: MetadataRoute.Sitemap = [];
  try {
    const activeGroups = await getActiveGroupsForSitemapChunk(0, 20000);
    const uniqueTags = new Set<string>();

    groupEntries = activeGroups.map((group) => {
      const canonicalPath = getGroupUrlPath(group as any);
      const lastModDate = group.updatedAt || group.publishedAt || group.createdAt;
      const parsedDate = lastModDate ? new Date(lastModDate) : now;
      const validDate = isNaN(parsedDate.getTime()) ? now : parsedDate;

      if (group.customTags && Array.isArray(group.customTags)) {
        for (const t of group.customTags) {
          if (t && t.trim()) {
            const cleanTag = t.trim().replace(/^#+/, '').toLowerCase();
            if (cleanTag && !ADULT_TAG_BLOCKLIST.has(cleanTag)) {
              uniqueTags.add(cleanTag);
            }
          }
        }
      }

      return {
        url: `${baseUrl}${canonicalPath}`,
        lastModified: validDate,
        changeFrequency: group.featured || group.isSticky ? 'daily' : 'weekly',
        priority: group.featured || group.isSticky ? 0.90 : 0.75,
      };
    });

    tagEntries = Array.from(uniqueTags).map((tag) => ({
      url: `${baseUrl}/tag/${encodeURIComponent(tag.toLowerCase().replace(/\s+/g, '-'))}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.80,
    }));
  } catch (err) {
    console.warn('[Sitemap Notice] Dynamic group lookup fallback:', err);
  }

  // 6. Dynamic Published Blog Posts (/blog/[slug]) — main domain only
  let blogEntries: MetadataRoute.Sitemap = [];
  try {
    const publishedPosts = await getPublishedBlogPosts({
      limit: 5000,
      domainScope: 'main',
    });
    blogEntries = publishedPosts.map((post) => {
      const parsedDate = post.updatedAt ? new Date(post.updatedAt) : now;
      return {
        url: `${baseUrl}/blog/${post.slug}`,
        lastModified: isNaN(parsedDate.getTime()) ? now : parsedDate,
        changeFrequency: 'weekly',
        priority: 0.85,
      };
    });
  } catch (err) {
    console.warn('[Sitemap Notice] Dynamic blog lookup fallback:', err);
  }

  // Deduplicate entries by URL to ensure pristine XML output
  const uniqueUrlMap = new Map<string, MetadataRoute.Sitemap[number]>();
  const combined = [
    ...staticGateways,
    ...categoryEntries,
    ...countryEntries,
    ...languageEntries,
    ...tagEntries,
    ...groupEntries,
    ...blogEntries,
  ];

  for (const entry of combined) {
    if (!uniqueUrlMap.has(entry.url)) {
      uniqueUrlMap.set(entry.url, entry);
    }
  }

  return Array.from(uniqueUrlMap.values());
}
