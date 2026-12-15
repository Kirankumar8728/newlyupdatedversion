import crypto from 'crypto';
import { revalidatePath } from 'next/cache';
import type { Group } from '@/src/types';
import { getSiteUrl } from '@/src/lib/rank';
import { getServerEnv } from '@/src/lib/env-loader';
import {
  getGroupUrlPath,
  categoryToSlug,
  countryToSlug,
  languageToSlug,
  tagToSlug,
  isAdultGroup,
} from '@/src/utils/helpers';
import { evaluateGroupIndexability } from '@/src/lib/google-quality-gate';

const PING_TIMEOUT_MS = 3500;

/**
 * Returns the IndexNow verification key served at /indexnow-key.txt.
 * Uses INDEXNOW_KEY env var if set, otherwise a deterministic 32-char hex key
 * so IndexNow works out-of-the-box without manual setup.
 */
export function getIndexNowKey(): string {
  const configured = (getServerEnv('INDEXNOW_KEY') || '').trim();
  if (configured && /^[a-zA-Z0-9-]{8,128}$/.test(configured)) {
    return configured;
  }
  return crypto
    .createHash('sha256')
    .update('grouplinks.app:indexnow:v1')
    .digest('hex')
    .slice(0, 32);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = PING_TIMEOUT_MS): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Revalidates Next.js ISR caches for a group, its category/platform/region/language pages,
 * sitemaps, and RSS feed so Google & users see the new listing immediately.
 */
export function revalidateGroupDiscoveryRoutes(group: Partial<Group>): void {
  try {
    revalidatePath('/');
    revalidatePath('/sitemap.xml');
    revalidatePath('/sitemap-groups.xml');
    revalidatePath('/api/sitemap');
    revalidatePath('/api/sitemap.xml');
    revalidatePath('/feed.xml');
    revalidatePath('/rss.xml');

    if (group.slug) {
      revalidatePath(`/group/${group.slug}`);
      revalidatePath(`/community/${group.slug}`);
      revalidatePath(`/server/${group.slug}`);
    }
    if (group.id) {
      revalidatePath(`/group/${group.id}`);
    }
    if (group.platform) {
      const plat = group.platform.toLowerCase();
      revalidatePath(`/${plat}`);
      revalidatePath(`/${plat}-groups`);
      if (plat === 'telegram') revalidatePath('/telegram-channels');
      if (plat === 'discord') revalidatePath('/discord-servers');
      if (plat === 'reddit') revalidatePath('/reddit-communities');
    }
    if (group.category) {
      const catSlug = categoryToSlug(group.category);
      revalidatePath(`/categories/${catSlug}`);
      revalidatePath(`/category/${catSlug}`);
    }
    if (group.region) {
      revalidatePath(`/country/${countryToSlug(group.region)}`);
    }
    if (group.language) {
      revalidatePath(`/language/${languageToSlug(group.language)}`);
    }
    if (Array.isArray(group.customTags)) {
      for (const tag of group.customTags.slice(0, 6)) {
        const ts = tagToSlug(tag);
        if (ts) revalidatePath(`/tag/${ts}`);
      }
    }
  } catch {}
}

/**
 * Pings Google's PubSubHubbub / WebSub hub so Google Discover & Feed crawlers
 * immediately poll /feed.xml within seconds of a new group or article going live.
 */
async function pingWebSubHub(feedUrl: string): Promise<boolean> {
  const body = new URLSearchParams({
    'hub.mode': 'publish',
    'hub.url': feedUrl,
  });

  const res = await fetchWithTimeout('https://pubsubhubbub.appspot.com/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return Boolean(res && (res.status === 204 || res.ok));
}

/**
 * Submits URLs to IndexNow (Bing, Yandex, DuckDuckGo, Naver, Seznam, Yep).
 */
async function submitToIndexNow(host: string, origin: string, urlList: string[]): Promise<boolean> {
  if (!urlList.length) return false;
  const key = getIndexNowKey();
  const payload = {
    host,
    key,
    keyLocation: `${origin}/indexnow-key.txt`,
    urlList: urlList.slice(0, 200),
  };

  const res = await fetchWithTimeout('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });

  return Boolean(res && (res.status === 200 || res.status === 202));
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Optional Google Indexing API push (when GOOGLE_INDEXING_CLIENT_EMAIL and
 * GOOGLE_INDEXING_PRIVATE_KEY are configured in server environment variables).
 * Uses native Node crypto RS256 signing — zero external dependencies.
 */
async function submitToGoogleIndexingApi(urls: string[]): Promise<number> {
  const clientEmail = (getServerEnv('GOOGLE_INDEXING_CLIENT_EMAIL') || '').trim();
  const rawPrivateKey = (getServerEnv('GOOGLE_INDEXING_PRIVATE_KEY') || '').trim();
  if (!clientEmail || !rawPrivateKey || urls.length === 0) {
    return 0;
  }

  try {
    const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/indexing',
        aud: 'https://oauth2.googleapis.com/token',
        exp: nowSec + 3600,
        iat: nowSec,
      })
    );
    const unsignedJwt = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedJwt);
    signer.end();
    const signature = base64UrlEncode(signer.sign(privateKey));
    const jwt = `${unsignedJwt}.${signature}`;

    const tokenRes = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }).toString(),
    });

    if (!tokenRes || !tokenRes.ok) return 0;
    const tokenData: any = await tokenRes.json().catch(() => null);
    const accessToken = tokenData?.access_token;
    if (!accessToken) return 0;

    let pushed = 0;
    for (const targetUrl of urls.slice(0, 15)) {
      const idxRes = await fetchWithTimeout(
        'https://indexing.googleapis.com/v3/urlNotifications:publish',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            url: targetUrl,
            type: 'URL_UPDATED',
          }),
        },
        3000
      );
      if (idxRes && idxRes.ok) pushed++;
    }
    return pushed;
  } catch {
    return 0;
  }
}

/**
 * Fire-and-forget instant search engine notification whenever a new group is listed or updated.
 * Never throws or blocks user requests.
 */
export async function notifySearchEnginesNewGroup(group: Partial<Group>): Promise<void> {
  try {
    if (!group || (!group.slug && !group.id)) return;
    revalidateGroupDiscoveryRoutes(group);

    // Avoid pinging external search engines during localhost development
    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd && getServerEnv('ENABLE_DEV_INDEXING_PING') !== 'true') {
      return;
    }

    // Only notify external search engines when the listing passes Google's quality gate
    if (!evaluateGroupIndexability(group).indexable) {
      return;
    }

    const adult = isAdultGroup(group as Group);
    const origin = adult
      ? 'https://adult.grouplinks.app'
      : getSiteUrl().replace(/\/+$/, '');
    const host = new URL(origin).hostname;

    const groupPath = getGroupUrlPath(group as Group);
    const groupUrl = `${origin}${groupPath}`;
    const urlsToIndex = [groupUrl];

    if (!adult) {
      if (group.category) {
        urlsToIndex.push(`${origin}/categories/${categoryToSlug(group.category)}`);
      }
      if (group.platform) {
        const plat = group.platform.toLowerCase();
        const platRoute =
          plat === 'discord'
            ? '/discord-servers'
            : plat === 'reddit'
            ? '/reddit-communities'
            : `/${plat}-groups`;
        urlsToIndex.push(`${origin}${platRoute}`);
      }
      urlsToIndex.push(`${origin}/`);
    }

    const uniqueUrls = Array.from(new Set(urlsToIndex));

    await Promise.allSettled([
      pingWebSubHub(`${origin}/feed.xml`),
      submitToIndexNow(host, origin, uniqueUrls),
      submitToGoogleIndexingApi([groupUrl]),
    ]);
  } catch {
    // Non-fatal: indexing ping must never impact group submission
  }
}

/**
 * Batch search-engine notification after bulk group imports.
 */
export async function notifySearchEnginesBatch(groups: Partial<Group>[]): Promise<void> {
  try {
    if (!Array.isArray(groups) || groups.length === 0) return;
    revalidatePath('/');
    revalidatePath('/sitemap.xml');
    revalidatePath('/api/sitemap');
    revalidatePath('/feed.xml');
    revalidatePath('/rss.xml');

    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd && getServerEnv('ENABLE_DEV_INDEXING_PING') !== 'true') {
      return;
    }

    const mainOrigin = getSiteUrl().replace(/\/+$/, '');
    const adultOrigin = 'https://adult.grouplinks.app';

    const mainUrls: string[] = [];
    const adultUrls: string[] = [];

    for (const g of groups) {
      if (!g || (!g.slug && !g.id)) continue;
      if (!evaluateGroupIndexability(g).indexable) continue;
      const adult = isAdultGroup(g as Group);
      const path = getGroupUrlPath(g as Group);
      if (adult) adultUrls.push(`${adultOrigin}${path}`);
      else mainUrls.push(`${mainOrigin}${path}`);
    }

    const tasks: Promise<any>[] = [];
    if (mainUrls.length > 0) {
      tasks.push(
        pingWebSubHub(`${mainOrigin}/feed.xml`),
        submitToIndexNow(new URL(mainOrigin).hostname, mainOrigin, mainUrls),
        submitToGoogleIndexingApi(mainUrls.slice(0, 15))
      );
    }
    if (adultUrls.length > 0) {
      tasks.push(
        pingWebSubHub(`${adultOrigin}/feed.xml`),
        submitToIndexNow(new URL(adultOrigin).hostname, adultOrigin, adultUrls)
      );
    }
    await Promise.allSettled(tasks);
  } catch {}
}

/**
 * Instant search engine notification when a blog article is published or updated.
 */
export async function notifySearchEnginesBlogPost(slug: string, isAdult = false): Promise<void> {
  try {
    if (!slug) return;
    revalidatePath('/blog');
    revalidatePath(`/blog/${slug}`);
    revalidatePath('/sitemap.xml');
    revalidatePath('/api/sitemap');
    revalidatePath('/feed.xml');
    revalidatePath('/rss.xml');

    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd && getServerEnv('ENABLE_DEV_INDEXING_PING') !== 'true') {
      return;
    }

    const origin = isAdult
      ? 'https://adult.grouplinks.app'
      : getSiteUrl().replace(/\/+$/, '');
    const postUrl = `${origin}/blog/${slug}`;

    await Promise.allSettled([
      pingWebSubHub(`${origin}/feed.xml`),
      submitToIndexNow(new URL(origin).hostname, origin, [postUrl, `${origin}/blog`]),
      submitToGoogleIndexingApi([postUrl]),
    ]);
  } catch {}
}
