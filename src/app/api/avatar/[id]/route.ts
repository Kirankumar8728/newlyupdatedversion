import { NextRequest, NextResponse } from 'next/server';
import { getGroupById, updateGroup } from '@/src/lib/groups-dal';
import { getCommunityFallbackAvatar, isAdultGroup } from '@/src/utils/helpers';
import { scrapeGroupMetadataDirect } from '@/src/lib/metadata-scraper';
import { findExistingR2UrlForGroup, readCdnFileBuffer } from '@/src/lib/r2';
import { processAndStoreImageLocally } from '@/src/lib/local-image-processor';

export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ id: string }>;
}

const TIMEOUT_LIMIT_MS = 4500;

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs: number = TIMEOUT_LIMIT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`Fetch to ${url} timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchFreshPlatformAvatar(url: string, platform: string): Promise<string | null> {
  if (!url) return null;
  const cleanUrl = url.trim();

  // 1. Telegram (supports public @handles, /s/handles, +inviteHashes, joinchat/hashes)
  if (platform === 'telegram' || cleanUrl.includes('t.me') || cleanUrl.includes('telegram.me')) {
    const plusMatch = cleanUrl.match(/(?:t\.me|telegram\.me)\/(\+[a-zA-Z0-9_-]{6,})/i);
    const joinchatMatch = cleanUrl.match(/(?:t\.me|telegram\.me)\/joinchat\/([a-zA-Z0-9_-]{6,})/i);
    const userMatch = cleanUrl.match(/(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{3,})/i);
    const handle = plusMatch?.[1]
      ? plusMatch[1]
      : joinchatMatch?.[1]
        ? `+${joinchatMatch[1]}`
        : userMatch?.[1];

    if (handle && !['joinchat', 'addstickers', 'share', 'contact', 's'].includes(handle.toLowerCase())) {
      const urlsToTry = handle.startsWith('+')
        ? [`https://t.me/${handle}`]
        : [`https://t.me/${handle}`, `https://t.me/s/${handle}`];

      for (const u of urlsToTry) {
        try {
          const previewRes = await fetchWithTimeout(
            u,
            {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
            },
            3000
          );
          if (previewRes.ok) {
            const html = await previewRes.text();
            const imgMatch =
              html.match(/class=["'][^"']*tgme_page_photo_image[^"']*["'][^>]*src=["']([^"']+)["']/i) ||
              html.match(/src=["']([^"']+)["'][^>]*class=["'][^"']*tgme_page_photo_image[^"']*["']/i) ||
              html.match(/class=["'][^"']*tgme_page_photo[^"']*["'][\s\S]*?<img[^>]+src=["']([^"']+)["']/i) ||
              html.match(/https:\/\/(?:cdn\d*\.telesco\.pe|telegram\.org)\/file\/[a-zA-Z0-9_-]+(?:\.[a-z0-9]+)?/i) ||
              html.match(/https:\/\/t\.me\/i\/userpic\/[a-zA-Z0-9_-]+/i);
            const foundImg = imgMatch ? imgMatch[1] || imgMatch[0] : null;
            if (foundImg) {
              return foundImg.replace(/&amp;/g, '&').trim();
            }
          }
        } catch {}
      }
    }
  }

  // 2. Discord
  if (platform === 'discord' || cleanUrl.includes('discord.gg') || cleanUrl.includes('discord.com/invite')) {
    const match = cleanUrl.match(/(?:discord\.gg|discord\.com\/invite)\/([a-zA-Z0-9_-]+)/i);
    const code = match ? match[1] : null;
    if (code) {
      try {
        const discordRes = await fetchWithTimeout(
          `https://discord.com/api/v10/invites/${code}`,
          {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GroupDirectory/1.0)' },
          },
          3000
        );
        if (discordRes.ok) {
          const data = await discordRes.json();
          const guildId = data?.guild?.id;
          const iconHash = data?.guild?.icon;
          if (guildId && iconHash) {
            return `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.webp?size=160`;
          }
        }
      } catch {}
    }
  }

  // 3. WhatsApp Groups & Channels
  if (platform === 'whatsapp' || cleanUrl.includes('chat.whatsapp.com') || cleanUrl.includes('whatsapp.com/channel')) {
    const channelMatch = cleanUrl.match(/whatsapp\.com\/channel\/([a-zA-Z0-9_-]{10,})/i);
    const groupMatch = cleanUrl.match(/chat\.whatsapp\.com\/([a-zA-Z0-9_-]{10,})/i);
    const targetUrl = channelMatch?.[1]
      ? `https://www.whatsapp.com/channel/${channelMatch[1]}`
      : groupMatch?.[1]
        ? `https://chat.whatsapp.com/${groupMatch[1]}`
        : null;

    if (targetUrl) {
      try {
        const waRes = await fetchWithTimeout(
          targetUrl,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
            },
          },
          3000
        );
        if (waRes.ok) {
          const html = await waRes.text();
          const ogMatch =
            html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
            html.match(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
          if (ogMatch?.[1] && !ogMatch[1].includes('whatsapp.com/images/default')) {
            return ogMatch[1].replace(/&amp;/g, '&').trim();
          }
        }
      } catch {}
    }
  }

  // 4. Fallback to full metadata scraper (Reddit, Facebook, etc.)
  try {
    const scraped = await scrapeGroupMetadataDirect(cleanUrl, platform as any);
    if (scraped?.imageUrl && scraped.imageUrl.startsWith('http')) {
      return scraped.imageUrl.replace(/&amp;/g, '&').trim();
    }
  } catch {}

  return null;
}

function inferContentTypeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'image/jpeg';
}

function isLegacyCloudflareR2Url(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('.r2.dev') ||
    lower.includes('r2.cloudflarestorage.com') ||
    lower.includes('imagedelivery.net') ||
    lower.includes('cloudflare-ipfs.com')
  );
}

async function fetchImagePayload(
  imageUrl: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    if (!imageUrl || isLegacyCloudflareR2Url(imageUrl)) {
      return null;
    }

    if (imageUrl.startsWith('data:')) {
      const [header, base64Data] = imageUrl.split(',');
      const mime = header.split(';')[0].replace('data:', '') || 'image/svg+xml';
      return { buffer: Buffer.from(base64Data, 'base64'), contentType: mime };
    }

    // Fast path: read cdn.grouplinks.app assets directly from local persistent CDN storage (<2ms, zero network loopback)
    try {
      const parsed = new URL(imageUrl);
      if (parsed.hostname.toLowerCase() === 'cdn.grouplinks.app') {
        const localAsset = readCdnFileBuffer(parsed.pathname);
        if (localAsset && localAsset.buffer.length > 50) {
          return {
            buffer: localAsset.buffer,
            contentType: inferContentTypeFromPath(localAsset.filePath),
          };
        }
      }
    } catch {}

    const res = await fetchWithTimeout(
      imageUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        },
      },
      2800
    );

    if (res.ok) {
      const contentType = res.headers.get('content-type') || 'image/jpeg';
      if (contentType.startsWith('image/')) {
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length > 100) {
          return { buffer, contentType };
        }
      }
    }
  } catch {}

  return null;
}

function buildImageResponse(buffer: Buffer, contentType: string): NextResponse {
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=43200',
    },
  });
}

function serveSvgFallback(title?: string, platform?: string, id?: string | number): NextResponse {
  const dataUri = getCommunityFallbackAvatar(title || 'Community', platform || 'other', id || 'default');
  const svgContent = decodeURIComponent(dataUri.replace(/^data:image\/svg\+xml;utf8,/, ''));
  return new NextResponse(svgContent, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
      'X-Fallback-Reason': 'deterministic-svg',
    },
  });
}

async function resolveAvatar(id: string): Promise<NextResponse> {
  const dbPromise = getGroupById(id);
  const dbTimeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000));
  const group = await Promise.race([dbPromise, dbTimeoutPromise]);

  const title = group?.title || 'Community';
  const platform = group?.platform || 'other';

  if (!group) {
    return serveSvgFallback(title, platform, id);
  }

  const adult = isAdultGroup(group);

  // 1. Try streaming the existing group.imageUrl if present (skips dead Cloudflare R2 URLs)
  if (group.imageUrl && group.imageUrl.startsWith('http') && !isLegacyCloudflareR2Url(group.imageUrl)) {
    const initial = await fetchImagePayload(group.imageUrl);
    if (initial) {
      // Asynchronously mirror non-adult external URLs into direct cdn.grouplinks.app storage
      if (!adult && !group.imageUrl.includes('cdn.grouplinks.app')) {
        processAndStoreImageLocally(initial.buffer, platform, title, false)
          .then((stored) => {
            if (stored.success && stored.imageUrl && stored.imageUrl.includes('cdn.grouplinks.app')) {
              updateGroup(group.id, {
                imageUrl: stored.imageUrl,
                bannerUrl: stored.imageUrl,
                isManualEdit: true,
              }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      return buildImageResponse(initial.buffer, initial.contentType);
    }
  }

  // 2. For non-adult groups, check if an existing image already lives in cdn.grouplinks.app storage
  if (!adult) {
    const cdnUrl =
      (await findExistingR2UrlForGroup(platform, title, group.id)) ||
      (group.slug && group.slug !== group.id
        ? await findExistingR2UrlForGroup(platform, title, group.slug)
        : null);

    if (cdnUrl) {
      const cdnPayload = await fetchImagePayload(cdnUrl);
      if (cdnPayload) {
        updateGroup(group.id, {
          imageUrl: cdnUrl,
          bannerUrl: cdnUrl,
          isManualEdit: true,
        }).catch(() => {});
        return buildImageResponse(cdnPayload.buffer, cdnPayload.contentType);
      }
    }
  }

  // 3. Existing image missing or expired (403/404/timeout) -> Retrieve fresh URL from platform live
  if (group.url) {
    const freshUrl = await fetchFreshPlatformAvatar(group.url, platform);
    if (freshUrl && freshUrl !== group.imageUrl) {
      const freshPayload = await fetchImagePayload(freshUrl);
      if (freshPayload) {
        if (!adult) {
          // Store verified fresh buffer directly on cdn.grouplinks.app and persist permanent URL
          processAndStoreImageLocally(freshPayload.buffer, platform, title, false)
            .then((stored) => {
              const targetUrl =
                stored.success && stored.imageUrl && stored.imageUrl.includes('cdn.grouplinks.app')
                  ? stored.imageUrl
                  : freshUrl;
              updateGroup(group.id, {
                imageUrl: targetUrl,
                bannerUrl: targetUrl,
                isManualEdit: true,
              }).catch(() => {});
            })
            .catch(() => {
              updateGroup(group.id, { imageUrl: freshUrl, bannerUrl: freshUrl }).catch(() => {});
            });
        } else {
          updateGroup(group.id, { imageUrl: freshUrl, bannerUrl: freshUrl }).catch(() => {});
        }
        return buildImageResponse(freshPayload.buffer, freshPayload.contentType);
      }
    }
  }

  return serveSvgFallback(title, platform, id);
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;

    const response = await Promise.race([
      resolveAvatar(id),
      new Promise<NextResponse>((resolve) => {
        setTimeout(() => {
          resolve(serveSvgFallback('Community', 'other', id));
        }, TIMEOUT_LIMIT_MS);
      }),
    ]);

    return response;
  } catch {
    return serveSvgFallback('Community', 'other', 'default');
  }
}
