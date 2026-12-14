import { Group } from '@/src/types';
import { getCategoryFallbackImage, isAdultGroup } from '@/src/utils/helpers';
import { scrapeGroupMetadataDirect } from '@/src/lib/metadata-scraper';
import { processAndStoreImageLocally } from '@/src/lib/local-image-processor';
import {
  CdnLookupIndex,
  CDN_PUBLIC_DOMAIN,
  findExistingCdnUrlForGroup,
  readCdnFileBuffer,
  uploadToCdn,
  verifyImageUrlLoads,
} from '@/src/lib/r2';
import { updateGroup } from '@/src/lib/groups-dal';

export type RestoreImageOutcome =
  | 'ok_cdn'
  | 'restored_r2'
  | 'restored_live'
  | 'fallback_applied'
  | 'skipped_adult'
  | 'failed';

export interface RestoreGroupImageResult {
  groupId: string;
  title: string;
  outcome: RestoreImageOutcome;
  imageUrl: string;
  bannerUrl: string;
  updated: boolean;
  source: string;
  message: string;
  updatedGroup?: Group;
}

export function isCdnUrl(url?: string): boolean {
  return Boolean(url && typeof url === 'string' && url.toLowerCase().includes('cdn.grouplinks.app'));
}

export function isLegacyCloudflareUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.trim().toLowerCase();
  return (
    lower.includes('.r2.dev') ||
    lower.includes('r2.cloudflarestorage.com') ||
    lower.includes('cloudflare-ipfs.com') ||
    lower.includes('imagedelivery.net')
  );
}

/**
 * Checks whether a https://cdn.grouplinks.app/... URL physically exists on local CDN disk.
 * Returns false if the URL came from an old Cloudflare R2 bucket and has not been migrated to local disk yet.
 */
export function isLocalCdnFilePresent(url?: string): boolean {
  if (!isCdnUrl(url)) return false;
  try {
    const parsed = new URL(url!.trim());
    const asset = readCdnFileBuffer(parsed.pathname);
    return Boolean(asset && asset.buffer.length >= 50);
  } catch {
    return false;
  }
}

function isSvgOrPlaceholder(url?: string): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim().toLowerCase();
  return (
    !trimmed ||
    trimmed.startsWith('data:image/svg+xml') ||
    trimmed.includes('fallback') ||
    trimmed.includes('unsplash.com')
  );
}

async function downloadValidImageBuffer(url: string, timeoutMs: number = 5500): Promise<Buffer | null> {
  if (!url || !url.startsWith('http')) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.trim().replace(/&amp;/g, '&'), {
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
      return null;
    }
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length < 150 || buffer.length > 10 * 1024 * 1024) {
      return null;
    }
    return buffer;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function commitImageUpdates(
  group: Group,
  imageUrl: string,
  bannerUrl: string
): Promise<Group | null> {
  const needsUpdate = group.imageUrl !== imageUrl || group.bannerUrl !== bannerUrl;
  if (!needsUpdate) return group;

  return await updateGroup(group.id, {
    imageUrl,
    bannerUrl,
    category: group.category,
    title: group.title,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Checks and restores a single group's icon & banner using direct cdn.grouplinks.app storage (ZERO Cloudflare R2):
 * 1. If already physically present on local cdn.grouplinks.app disk, keeps it as OK.
 * 2. If pointing to an old Cloudflare-hosted cdn.grouplinks.app URL not yet on local disk,
 *    attempts to pull the asset once and save it directly to local cdn.grouplinks.app disk at the same key.
 * 3. Searches local cdn.grouplinks.app index for a matching asset by platform/title/slug/id.
 * 4. Tries downloading an active external platform image URL and saving WebP directly to cdn.grouplinks.app.
 * 5. Tries live re-scraping the group's invite link and saving WebP directly to cdn.grouplinks.app.
 * 6. Applies clean deterministic category fallback SVG if all sources are unavailable.
 * Adult 18+ groups never store images on cdn.grouplinks.app.
 */
export async function restoreSingleGroupImage(
  group: Group,
  options: { r2Index?: CdnLookupIndex | null; skipRescrape?: boolean } = {}
): Promise<RestoreGroupImageResult> {
  const adult = isAdultGroup(group);
  const category = adult ? 'Adult / 18+' : group.category;
  const currentImg = (group.imageUrl || '').trim();
  const currentBanner = (group.bannerUrl || '').trim();

  // Adult 18+ policy: verify/recover external link or apply adult 18+ fallback without cdn.grouplinks.app storage
  if (adult) {
    if (
      currentImg &&
      !isCdnUrl(currentImg) &&
      !isLegacyCloudflareUrl(currentImg) &&
      !isSvgOrPlaceholder(currentImg)
    ) {
      const ok = await verifyImageUrlLoads(currentImg, 3500);
      if (ok) {
        const nextBanner =
          !isSvgOrPlaceholder(currentBanner) &&
          !isCdnUrl(currentBanner) &&
          !isLegacyCloudflareUrl(currentBanner)
            ? currentBanner
            : currentImg;
        const updatedGroup = await commitImageUpdates(group, currentImg, nextBanner);
        return {
          groupId: group.id,
          title: group.title,
          outcome: 'ok_cdn',
          imageUrl: currentImg,
          bannerUrl: nextBanner,
          updated: Boolean(updatedGroup && currentBanner !== nextBanner),
          source: 'live_external',
          message: 'Existing adult community image is reachable.',
          updatedGroup: updatedGroup || { ...group, imageUrl: currentImg, bannerUrl: nextBanner },
        };
      }
    }

    if (!options.skipRescrape && group.url && group.url.startsWith('http')) {
      try {
        const scraped = await scrapeGroupMetadataDirect(group.url, group.platform);
        if (
          scraped?.imageUrl &&
          !isSvgOrPlaceholder(scraped.imageUrl) &&
          !isCdnUrl(scraped.imageUrl) &&
          !isLegacyCloudflareUrl(scraped.imageUrl)
        ) {
          const ok = await verifyImageUrlLoads(scraped.imageUrl, 3500);
          if (ok) {
            const updatedGroup = await commitImageUpdates(group, scraped.imageUrl, scraped.imageUrl);
            return {
              groupId: group.id,
              title: group.title,
              outcome: 'restored_live',
              imageUrl: scraped.imageUrl,
              bannerUrl: scraped.imageUrl,
              updated: true,
              source: 'rescrape_external',
              message: 'Recovered live external image without CDN storage.',
              updatedGroup: updatedGroup || { ...group, imageUrl: scraped.imageUrl, bannerUrl: scraped.imageUrl },
            };
          }
        }
      } catch {}
    }

    const fallbackAvatar = getCategoryFallbackImage('Adult / 18+', false, group.title);
    const fallbackBanner = getCategoryFallbackImage('Adult / 18+', true, group.title);
    const updatedGroup = await commitImageUpdates(group, fallbackAvatar, fallbackBanner);
    return {
      groupId: group.id,
      title: group.title,
      outcome: 'fallback_applied',
      imageUrl: fallbackAvatar,
      bannerUrl: fallbackBanner,
      updated: currentImg !== fallbackAvatar || currentBanner !== fallbackBanner,
      source: 'adult_fallback',
      message: 'Adult 18+ image unavailable; applied 18+ fallback image.',
      updatedGroup: updatedGroup || { ...group, imageUrl: fallbackAvatar, bannerUrl: fallbackBanner },
    };
  }

  // 1. Check if current imageUrl is already physically stored on local cdn.grouplinks.app disk
  if (isCdnUrl(currentImg)) {
    if (isLocalCdnFilePresent(currentImg)) {
      const nextBanner = isLocalCdnFilePresent(currentBanner) ? currentBanner : currentImg;
      const updated = currentBanner !== nextBanner;
      const updatedGroup = updated ? await commitImageUpdates(group, currentImg, nextBanner) : group;
      return {
        groupId: group.id,
        title: group.title,
        outcome: 'ok_cdn',
        imageUrl: currentImg,
        bannerUrl: nextBanner,
        updated,
        source: CDN_PUBLIC_DOMAIN,
        message: 'Image is stored locally on cdn.grouplinks.app and loading cleanly.',
        updatedGroup: updatedGroup || { ...group, imageUrl: currentImg, bannerUrl: nextBanner },
      };
    }

    // Old Cloudflare-hosted cdn.grouplinks.app URL not yet on local disk -> pull once & save locally at the exact same key
    const migratedBuffer = await downloadValidImageBuffer(currentImg, 4500);
    if (migratedBuffer) {
      try {
        const parsed = new URL(currentImg);
        const key = parsed.pathname.replace(/^\/+/, '');
        const localCdnUrl = await uploadToCdn(key, migratedBuffer);
        const updatedGroup = await commitImageUpdates(group, localCdnUrl, localCdnUrl);
        return {
          groupId: group.id,
          title: group.title,
          outcome: 'restored_r2',
          imageUrl: localCdnUrl,
          bannerUrl: localCdnUrl,
          updated: true,
          source: 'migrated_old_cdn_to_local',
          message: 'Migrated old CDN image directly onto local cdn.grouplinks.app disk.',
          updatedGroup: updatedGroup || { ...group, imageUrl: localCdnUrl, bannerUrl: localCdnUrl },
        };
      } catch {}
    }
  }

  // 2. Check current bannerUrl if physically stored on local cdn.grouplinks.app disk
  if (isCdnUrl(currentBanner) && isLocalCdnFilePresent(currentBanner)) {
    const updatedGroup = await commitImageUpdates(group, currentBanner, currentBanner);
    return {
      groupId: group.id,
      title: group.title,
      outcome: 'restored_r2',
      imageUrl: currentBanner,
      bannerUrl: currentBanner,
      updated: true,
      source: 'cdn_banner',
      message: 'Restored avatar from local cdn.grouplinks.app banner file.',
      updatedGroup: updatedGroup || { ...group, imageUrl: currentBanner, bannerUrl: currentBanner },
    };
  }

  // 3. Look up existing local image on cdn.grouplinks.app disk by title/platform/slug/id
  const cdnCandidates = [group.id, group.slug].filter(Boolean) as string[];
  for (const idOrSlug of Array.from(new Set(cdnCandidates))) {
    const foundCdnUrl = await findExistingCdnUrlForGroup(
      group.platform || 'whatsapp',
      group.title || 'group',
      idOrSlug,
      options.r2Index
    );
    if (foundCdnUrl && isLocalCdnFilePresent(foundCdnUrl)) {
      const nextBanner = isLocalCdnFilePresent(currentBanner) ? currentBanner : foundCdnUrl;
      const updatedGroup = await commitImageUpdates(group, foundCdnUrl, nextBanner);
      return {
        groupId: group.id,
        title: group.title,
        outcome: 'restored_r2',
        imageUrl: foundCdnUrl,
        bannerUrl: nextBanner,
        updated: true,
        source: 'cdn_lookup',
        message: 'Found and verified existing local image on cdn.grouplinks.app.',
        updatedGroup: updatedGroup || { ...group, imageUrl: foundCdnUrl, bannerUrl: nextBanner },
      };
    }
  }

  // 4. Try downloading existing external imageUrl (skipping dead legacy Cloudflare R2 domains) and storing on cdn.grouplinks.app
  if (
    currentImg &&
    !isCdnUrl(currentImg) &&
    !isLegacyCloudflareUrl(currentImg) &&
    !isSvgOrPlaceholder(currentImg) &&
    currentImg.startsWith('http')
  ) {
    const buffer = await downloadValidImageBuffer(currentImg, 5500);
    if (buffer) {
      const processed = await processAndStoreImageLocally(
        buffer,
        group.platform || 'whatsapp',
        group.title || 'group-icon',
        false
      );
      if (processed.success && processed.imageUrl && isCdnUrl(processed.imageUrl)) {
        const updatedGroup = await commitImageUpdates(group, processed.imageUrl, processed.imageUrl);
        return {
          groupId: group.id,
          title: group.title,
          outcome: 'restored_live',
          imageUrl: processed.imageUrl,
          bannerUrl: processed.imageUrl,
          updated: true,
          source: 'external_mirrored_to_cdn',
          message: 'Saved active external image directly to cdn.grouplinks.app.',
          updatedGroup: updatedGroup || { ...group, imageUrl: processed.imageUrl, bannerUrl: processed.imageUrl },
        };
      }
    }
  }

  // 5. Try live re-scrape from invite URL and save fresh WebP directly to cdn.grouplinks.app
  if (!options.skipRescrape && group.url && group.url.startsWith('http')) {
    try {
      const scraped = await scrapeGroupMetadataDirect(group.url, group.platform);
      if (
        scraped?.imageUrl &&
        !isSvgOrPlaceholder(scraped.imageUrl) &&
        !isLegacyCloudflareUrl(scraped.imageUrl)
      ) {
        const buffer = await downloadValidImageBuffer(scraped.imageUrl, 6000);
        if (buffer) {
          const processed = await processAndStoreImageLocally(
            buffer,
            group.platform || 'whatsapp',
            scraped.title || group.title || 'group-icon',
            false
          );
          if (processed.success && processed.imageUrl && isCdnUrl(processed.imageUrl)) {
            const updatedGroup = await commitImageUpdates(group, processed.imageUrl, processed.imageUrl);
            return {
              groupId: group.id,
              title: group.title,
              outcome: 'restored_live',
              imageUrl: processed.imageUrl,
              bannerUrl: processed.imageUrl,
              updated: true,
              source: 'live_rescrape_to_cdn',
              message: 'Re-scraped fresh image from platform and saved to cdn.grouplinks.app.',
              updatedGroup: updatedGroup || { ...group, imageUrl: processed.imageUrl, bannerUrl: processed.imageUrl },
            };
          }
        }
      }
    } catch {}
  }

  // 6. All sources unavailable -> apply clean category fallback image
  const fallbackAvatar = getCategoryFallbackImage(category, false, group.title);
  const fallbackBanner = getCategoryFallbackImage(category, true, group.title);
  const updatedGroup = await commitImageUpdates(group, fallbackAvatar, fallbackBanner);

  return {
    groupId: group.id,
    title: group.title,
    outcome: 'fallback_applied',
    imageUrl: fallbackAvatar,
    bannerUrl: fallbackBanner,
    updated: currentImg !== fallbackAvatar || currentBanner !== fallbackBanner,
    source: 'category_fallback',
    message: 'Image unavailable on cdn.grouplinks.app or origin; applied category fallback image.',
    updatedGroup: updatedGroup || { ...group, imageUrl: fallbackAvatar, bannerUrl: fallbackBanner },
  };
}
