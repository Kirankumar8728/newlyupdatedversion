import { Group } from '@/src/types';
import { getCategoryFallbackImage, isAdultGroup } from '@/src/utils/helpers';
import { scrapeGroupMetadataDirect } from '@/src/lib/metadata-scraper';
import { processAndStoreImageLocally } from '@/src/lib/local-image-processor';
import {
  R2LookupIndex,
  R2_PUBLIC_CDN_DOMAIN,
  findExistingR2UrlForGroup,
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

function isCdnUrl(url?: string): boolean {
  return Boolean(url && typeof url === 'string' && url.toLowerCase().includes('cdn.grouplinks.app'));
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

async function downloadValidImageBuffer(url: string, timeoutMs: number = 6000): Promise<Buffer | null> {
  if (!url || !url.startsWith('http')) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.trim().replace(/&amp;/g, '&'), {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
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
 * Checks and restores a single group's icon & banner:
 * 1. If already loading from cdn.grouplinks.app (200 OK image), keeps it as OK.
 * 2. Searches R2 bucket index / legacy keys for an existing image on cdn.grouplinks.app.
 * 3. Tries downloading existing external image URL and storing in R2.
 * 4. Tries live re-scraping the invite URL and storing valid image in R2.
 * 5. Applies clean deterministic category fallback SVG if no valid image is available.
 * Adult 18+ groups never upload or store images on cdn.grouplinks.app.
 */
export async function restoreSingleGroupImage(
  group: Group,
  options: { r2Index?: R2LookupIndex | null; skipRescrape?: boolean } = {}
): Promise<RestoreGroupImageResult> {
  const adult = isAdultGroup(group);
  const category = adult ? 'Adult / 18+' : group.category;
  const currentImg = (group.imageUrl || '').trim();
  const currentBanner = (group.bannerUrl || '').trim();

  // Adult 18+ policy: verify/recover external link or apply adult 18+ fallback without R2 upload
  if (adult) {
    if (currentImg && !isCdnUrl(currentImg) && !isSvgOrPlaceholder(currentImg)) {
      const ok = await verifyImageUrlLoads(currentImg, 3500);
      if (ok) {
        const nextBanner = !isSvgOrPlaceholder(currentBanner) && !isCdnUrl(currentBanner) ? currentBanner : currentImg;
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
        if (scraped?.imageUrl && !isSvgOrPlaceholder(scraped.imageUrl) && !isCdnUrl(scraped.imageUrl)) {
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
              message: 'Recovered live external image without R2 storage.',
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

  // 1. Check current imageUrl if hosted on cdn.grouplinks.app
  if (isCdnUrl(currentImg)) {
    const loads = await verifyImageUrlLoads(currentImg, 4000);
    if (loads) {
      const nextBanner = isCdnUrl(currentBanner) ? currentBanner : currentImg;
      const updated = currentBanner !== nextBanner;
      const updatedGroup = updated ? await commitImageUpdates(group, currentImg, nextBanner) : group;
      return {
        groupId: group.id,
        title: group.title,
        outcome: 'ok_cdn',
        imageUrl: currentImg,
        bannerUrl: nextBanner,
        updated,
        source: R2_PUBLIC_CDN_DOMAIN,
        message: 'Image is available and loading cleanly from cdn.grouplinks.app.',
        updatedGroup: updatedGroup || { ...group, imageUrl: currentImg, bannerUrl: nextBanner },
      };
    }
  }

  // 2. Check current bannerUrl if hosted on cdn.grouplinks.app
  if (isCdnUrl(currentBanner)) {
    const loads = await verifyImageUrlLoads(currentBanner, 4000);
    if (loads) {
      const updatedGroup = await commitImageUpdates(group, currentBanner, currentBanner);
      return {
        groupId: group.id,
        title: group.title,
        outcome: 'restored_r2',
        imageUrl: currentBanner,
        bannerUrl: currentBanner,
        updated: true,
        source: 'cdn_banner',
        message: 'Restored avatar from verified cdn.grouplinks.app banner URL.',
        updatedGroup: updatedGroup || { ...group, imageUrl: currentBanner, bannerUrl: currentBanner },
      };
    }
  }

  // 3. Look up existing image in Cloudflare R2 by title/platform/slug/id
  const r2Candidates = [group.id, group.slug].filter(Boolean) as string[];
  for (const idOrSlug of Array.from(new Set(r2Candidates))) {
    const foundR2Url = await findExistingR2UrlForGroup(
      group.platform || 'whatsapp',
      group.title || 'group',
      idOrSlug,
      options.r2Index
    );
    if (foundR2Url) {
      const nextBanner = isCdnUrl(currentBanner) && (await verifyImageUrlLoads(currentBanner, 3000))
        ? currentBanner
        : foundR2Url;
      const updatedGroup = await commitImageUpdates(group, foundR2Url, nextBanner);
      return {
        groupId: group.id,
        title: group.title,
        outcome: 'restored_r2',
        imageUrl: foundR2Url,
        bannerUrl: nextBanner,
        updated: true,
        source: 'r2_lookup',
        message: 'Found and verified existing image in Cloudflare R2 (cdn.grouplinks.app).',
        updatedGroup: updatedGroup || { ...group, imageUrl: foundR2Url, bannerUrl: nextBanner },
      };
    }
  }

  // 4. Try downloading existing external imageUrl and mirroring to R2
  if (currentImg && !isCdnUrl(currentImg) && !isSvgOrPlaceholder(currentImg) && currentImg.startsWith('http')) {
    const buffer = await downloadValidImageBuffer(currentImg, 5500);
    if (buffer) {
      const processed = await processAndStoreImageLocally(
        buffer,
        group.platform || 'whatsapp',
        group.title || 'group-icon',
        false
      );
      if (processed.success && processed.imageUrl && isCdnUrl(processed.imageUrl)) {
        const loads = await verifyImageUrlLoads(processed.imageUrl, 4000);
        if (loads) {
          const updatedGroup = await commitImageUpdates(group, processed.imageUrl, processed.imageUrl);
          return {
            groupId: group.id,
            title: group.title,
            outcome: 'restored_live',
            imageUrl: processed.imageUrl,
            bannerUrl: processed.imageUrl,
            updated: true,
            source: 'external_mirrored_to_r2',
            message: 'Mirrored active external image to cdn.grouplinks.app.',
            updatedGroup: updatedGroup || { ...group, imageUrl: processed.imageUrl, bannerUrl: processed.imageUrl },
          };
        }
      }
    }
  }

  // 5. Try live re-scrape from invite URL and upload buffer to R2
  if (!options.skipRescrape && group.url && group.url.startsWith('http')) {
    try {
      const scraped = await scrapeGroupMetadataDirect(group.url, group.platform);
      if (scraped?.imageUrl && !isSvgOrPlaceholder(scraped.imageUrl)) {
        const buffer = await downloadValidImageBuffer(scraped.imageUrl, 6000);
        if (buffer) {
          const processed = await processAndStoreImageLocally(
            buffer,
            group.platform || 'whatsapp',
            scraped.title || group.title || 'group-icon',
            false
          );
          if (processed.success && processed.imageUrl && isCdnUrl(processed.imageUrl)) {
            const loads = await verifyImageUrlLoads(processed.imageUrl, 4000);
            if (loads) {
              const updatedGroup = await commitImageUpdates(group, processed.imageUrl, processed.imageUrl);
              return {
                groupId: group.id,
                title: group.title,
                outcome: 'restored_live',
                imageUrl: processed.imageUrl,
                bannerUrl: processed.imageUrl,
                updated: true,
                source: 'live_rescrape_to_r2',
                message: 'Re-scraped fresh image from platform and uploaded to cdn.grouplinks.app.',
                updatedGroup: updatedGroup || { ...group, imageUrl: processed.imageUrl, bannerUrl: processed.imageUrl },
              };
            }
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
