import { NextRequest, NextResponse } from 'next/server';
import type { Group } from '@/src/types';
import { getGroups } from '@/src/lib/groups-dal';
import { getPublishedBlogPosts } from '@/src/lib/blog-dal';
import { getSiteUrl } from '@/src/lib/rank';
import { getGroupUrlPath, isAdultGroup } from '@/src/utils/helpers';
import { evaluateGroupIndexability, sanitizeDiscoverTitle } from '@/src/lib/google-quality-gate';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toRfc822(dateInput?: string | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toUTCString();
  return d.toUTCString();
}

interface FeedEntry {
  title: string;
  link: string;
  guid: string;
  description: string;
  pubDate: number;
  pubDateRfc: string;
  category: string;
  author: string;
  imageUrl: string;
}

export async function GET(req: NextRequest) {
  try {
    const reqHost = (
      req.headers.get('x-forwarded-host') ||
      req.headers.get('host') ||
      ''
    )
      .toLowerCase()
      .split(',')[0]
      .trim();

    const isAdultSub =
      reqHost.startsWith('adult.') ||
      reqHost.includes('adult.grouplinks.app') ||
      req.headers.get('x-adult-subdomain') === 'true';

    const baseUrl = isAdultSub
      ? 'https://adult.grouplinks.app'
      : getSiteUrl().replace(/\/+$/, '');

    const [groupsResult, publishedBlogs] = await Promise.all([
      getGroups({
        sort: 'newest',
        limit: 85,
        page: 1,
        showAdultOnly: isAdultSub,
        includeAdult: isAdultSub,
        hideAdultFilter: !isAdultSub,
      }).catch(() => ({ groups: [] as Group[], total: 0, page: 1, limit: 85, totalPages: 0 })),
      getPublishedBlogPosts({ limit: 40, domainScope: isAdultSub ? 'adult' : 'main' }).catch(() => []),
    ]);
    const allGroups: Group[] = groupsResult.groups || [];

    const entries: FeedEntry[] = [];

    // 1. Add published editorial blog articles (high value for Google Discover Follow)
    for (const post of publishedBlogs) {
      if (!post?.slug || post.status !== 'published') continue;
      const dateStr = post.publishedAt || post.updatedAt || post.createdAt;
      const ts = dateStr ? new Date(dateStr).getTime() : Date.now();
      const postUrl = `${baseUrl}/blog/${post.slug}`;
      const coverUrl =
        post.coverImage && post.coverImage.startsWith('http')
          ? post.coverImage
          : `${baseUrl}/api/og?type=blog&title=${encodeURIComponent(post.title)}&category=${encodeURIComponent(post.category || 'Guide')}`;

      entries.push({
        title: post.title,
        link: postUrl,
        guid: postUrl,
        description: post.excerpt || post.seoDescription || `Read ${post.title} on Group Links.`,
        pubDate: Number.isNaN(ts) ? Date.now() : ts,
        pubDateRfc: toRfc822(dateStr),
        category: post.category || 'Blog',
        author: post.authorName || 'Group Links Editorial',
        imageUrl: coverUrl,
      });
    }

    // 2. Add newest high-quality, Discover-eligible communities matching domain scope
    const formatPlatformLabel = (p?: string) => {
      const key = String(p || 'community').toLowerCase();
      const map: Record<string, string> = {
        whatsapp: 'WhatsApp',
        telegram: 'Telegram',
        discord: 'Discord',
        facebook: 'Facebook',
        signal: 'Signal',
        reddit: 'Reddit',
        snapchat: 'Snapchat',
        instagram: 'Instagram',
      };
      return map[key] || 'Community';
    };

    const scopedGroups = allGroups
      .filter((g) => {
        if (!g) return false;
        const adult = isAdultGroup(g);
        if (isAdultSub ? !adult : adult) return false;
        // February 2026 Discover Core Update: only syndicate substantive, non-thin, non-clickbait listings
        return evaluateGroupIndexability(g).discoverEligible;
      })
      .sort((a, b) => {
        const ta = new Date(a.publishedAt || a.createdAt || 0).getTime() || 0;
        const tb = new Date(b.publishedAt || b.createdAt || 0).getTime() || 0;
        return tb - ta;
      })
      .slice(0, 60);

    for (const group of scopedGroups) {
      const urlPath = getGroupUrlPath(group);
      const groupUrl = `${baseUrl}${urlPath}`;
      const dateStr = group.publishedAt || group.updatedAt || group.createdAt;
      const ts = dateStr ? new Date(dateStr).getTime() : Date.now();
      const cleanTitle = sanitizeDiscoverTitle(group.title);
      const platformLabel = formatPlatformLabel(group.platform);
      const discoverCardUrl = `${baseUrl}/api/og?type=group&id=${encodeURIComponent(group.id)}&title=${encodeURIComponent(cleanTitle.slice(0, 90))}&platform=${encodeURIComponent(group.platform || 'other')}&category=${encodeURIComponent(group.category || 'Community')}&members=${Number(group.memberCount) || 0}`;

      entries.push({
        title: `${cleanTitle} — ${platformLabel} Community`,
        link: groupUrl,
        guid: groupUrl,
        description: group.description!.trim(),
        pubDate: Number.isNaN(ts) ? Date.now() : ts,
        pubDateRfc: toRfc822(dateStr),
        category: group.category || 'Communities',
        author: group.authorName || 'Group Links Directory',
        imageUrl: discoverCardUrl,
      });
    }

    entries.sort((a, b) => b.pubDate - a.pubDate);
    const finalItems = entries.slice(0, 100);
    const feedTitle = isAdultSub
      ? 'Adult Group Links (18+) — Latest Communities'
      : 'Group Links — Latest Active WhatsApp, Telegram & Discord Communities';
    const feedDescription = isAdultSub
      ? 'Newest active 18+ Telegram, WhatsApp, and Discord communities.'
      : 'Real-time feed of newly listed active WhatsApp groups, Telegram channels, Discord servers, Reddit communities, and editorial guides.';
    const selfUrl = `${baseUrl}/feed.xml`;
    const lastBuildDate = finalItems[0]?.pubDateRfc || new Date().toUTCString();

    const itemsXml = finalItems
      .map(
        (item) => `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>
      <pubDate>${escapeXml(item.pubDateRfc)}</pubDate>
      <dc:creator>${escapeXml(item.author)}</dc:creator>
      <category>${escapeXml(item.category)}</category>
      <description><![CDATA[${item.description.replace(/]]>/g, ']]]]><![CDATA[>')}]]></description>
      <enclosure url="${escapeXml(item.imageUrl)}" type="image/png" length="0" />
      <media:content url="${escapeXml(item.imageUrl)}" medium="image" type="image/png" width="1200" height="630" />
    </item>`
      )
      .join('\n');

    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:media="http://search.yahoo.com/mrss/"
  xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${escapeXml(feedTitle)}</title>
    <link>${escapeXml(baseUrl)}</link>
    <description>${escapeXml(feedDescription)}</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />
    <atom:link href="https://pubsubhubbub.appspot.com/" rel="hub" />
    <image>
      <url>${escapeXml(`${baseUrl}/api/og?type=home`)}</url>
      <title>${escapeXml(feedTitle)}</title>
      <link>${escapeXml(baseUrl)}</link>
    </image>
${itemsXml}
  </channel>
</rss>`;

    return new NextResponse(rssXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=1800',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[Feed /feed.xml] Error generating RSS feed:', err);
    return new NextResponse(
      `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Group Links</title><link>https://grouplinks.app</link><description>Active Communities Directory</description></channel></rss>`,
      {
        status: 200,
        headers: {
          'Content-Type': 'application/rss+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        },
      }
    );
  }
}
