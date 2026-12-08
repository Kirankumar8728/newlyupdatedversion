import { NextResponse } from 'next/server';
import { getSiteUrl } from '@/src/lib/rank';
import { getDynamicSitemapData } from '@/src/lib/groups-dal';
import { getGroupUrlPath } from '@/src/utils/helpers';

export const dynamic = 'force-dynamic';

function escapeXml(unsafe: string): string {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toSafeIsoDate(value: string | undefined, fallbackIso: string): string {
  if (!value) return fallbackIso;
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? fallbackIso : parsed.toISOString();
}

/**
 * GET /api/sitemap.xml
 *
 * Dynamically generates a standards-compliant XML sitemap containing
 * all active groups, categories, and tags from the database.
 * Respects domain isolation (adult.grouplinks.app vs main domain) and Safe Mode.
 */
export async function GET() {
  try {
    const { groups, categories, tags, isAdultSubdomain } = await getDynamicSitemapData();
    const baseUrl = isAdultSubdomain
      ? 'https://adult.grouplinks.app'
      : getSiteUrl().replace(/\/+$/, '');
    const nowIso = new Date().toISOString();
    const seenUrls = new Set<string>();

    const lines: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ];

    const appendUrl = (entry: {
      loc: string;
      lastmod: string;
      changefreq: 'hourly' | 'daily' | 'weekly' | 'monthly';
      priority: string;
      imageUrl?: string;
      imageTitle?: string;
    }) => {
      if (seenUrls.has(entry.loc)) return;
      seenUrls.add(entry.loc);

      lines.push('  <url>');
      lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
      lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
      lines.push(`    <priority>${entry.priority}</priority>`);
      if (entry.imageUrl && /^https?:\/\//i.test(entry.imageUrl)) {
        lines.push('    <image:image>');
        lines.push(`      <image:loc>${escapeXml(entry.imageUrl)}</image:loc>`);
        if (entry.imageTitle) {
          lines.push(`      <image:title>${escapeXml(entry.imageTitle)}</image:title>`);
        }
        lines.push('    </image:image>');
      }
      lines.push('  </url>');
    };

    // 1. Root & Directory Hubs
    appendUrl({
      loc: `${baseUrl}/`,
      lastmod: nowIso,
      changefreq: 'daily',
      priority: '1.0',
    });

    if (!isAdultSubdomain) {
      const hubPaths = [
        { path: '/whatsapp-groups', priority: '0.95' },
        { path: '/telegram-channels', priority: '0.95' },
        { path: '/telegram-groups', priority: '0.95' },
        { path: '/discord-servers', priority: '0.95' },
        { path: '/instagram-groups', priority: '0.90' },
        { path: '/facebook-groups', priority: '0.90' },
        { path: '/signal-groups', priority: '0.85' },
        { path: '/reddit-communities', priority: '0.85' },
        { path: '/snapchat-groups', priority: '0.85' },
        { path: '/active24hours', priority: '0.90' },
        { path: '/active7days', priority: '0.90' },
        { path: '/categories', priority: '0.90' },
        { path: '/countries', priority: '0.85' },
        { path: '/languages', priority: '0.85' },
        { path: '/tags', priority: '0.85' },
        { path: '/blog', priority: '0.90' },
        { path: '/about', priority: '0.65' },
        { path: '/editorial-standards', priority: '0.65' },
        { path: '/verification', priority: '0.65' },
        { path: '/safety', priority: '0.65' },
        { path: '/guidelines', priority: '0.60' },
        { path: '/contact', priority: '0.60' },
        { path: '/dmca', priority: '0.50' },
        { path: '/privacy', priority: '0.50' },
        { path: '/terms', priority: '0.50' },
      ];
      for (const hub of hubPaths) {
        appendUrl({
          loc: `${baseUrl}${hub.path}`,
          lastmod: nowIso,
          changefreq: 'daily',
          priority: hub.priority,
        });
      }
    }

    // 2. Active Categories from Database & Taxonomy
    for (const cat of categories) {
      appendUrl({
        loc: `${baseUrl}/categories/${encodeURIComponent(cat.slug)}`,
        lastmod: toSafeIsoDate(cat.lastModified, nowIso),
        changefreq: 'daily',
        priority: cat.count > 0 ? '0.85' : '0.6',
      });
    }

    // 3. Active Tags extracted from Database Groups
    for (const tag of tags) {
      appendUrl({
        loc: `${baseUrl}/tag/${encodeURIComponent(tag.slug)}`,
        lastmod: toSafeIsoDate(tag.lastModified, nowIso),
        changefreq: 'daily',
        priority: tag.count >= 5 ? '0.8' : tag.count >= 2 ? '0.7' : '0.6',
      });
    }

    // 4. All Active Groups from Database
    for (const group of groups) {
      const groupPath = getGroupUrlPath(group as any);
      const lastmod = toSafeIsoDate(
        group.updatedAt || group.publishedAt || group.createdAt,
        nowIso
      );
      const isBoosted = Boolean(group.featured || group.isSticky || group.isPromoted);

      appendUrl({
        loc: `${baseUrl}${groupPath}`,
        lastmod,
        changefreq: isBoosted ? 'daily' : 'weekly',
        priority: isBoosted ? '0.9' : '0.75',
        imageUrl: group.imageUrl,
        imageTitle: group.title,
      });
    }

    lines.push('</urlset>');

    return new NextResponse(lines.join('\n'), {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
        'X-Robots-Tag': 'index, follow',
      },
    });
  } catch (err) {
    console.error('[/api/sitemap.xml] Failed to generate XML sitemap:', err);
    return new NextResponse(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
      {
        status: 500,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
