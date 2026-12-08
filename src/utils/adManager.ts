/**
 * Ad Management & Delivery Engine
 * Handles ad placement rendering, targeting (everywhere vs. safe-places only),
 * custom ad code injection, banner clicks/impressions, global/user show-hide controls, and local persistence.
 */

import { AdPlacement, AdSlot } from '../types';

const ADS_STORAGE_KEY = 'nexus_ad_placements_v1';
const GLOBAL_ADS_VISIBILITY_KEY = 'nexus_ads_global_visible_v1';
const USER_ADS_VISIBILITY_KEY = 'nexus_ads_user_visible_v1';

export function getAdSlotLocationLabel(slot: AdSlot): string {
  switch (slot) {
    case 'header_top':
      return 'Header Ad of Homepage';
    case 'feed_native':
      return 'In Groups Ad';
    case 'detail_banner':
      return 'Group Detail Page Ad';
    case 'above_join_button':
      return 'Join Page Top Ad';
    case 'rules_banner':
      return 'Join Page Middle Rules Ad';
    case 'join_button_ad':
      return 'Join Page Below Ad';
    case 'footer_banner':
    case 'footer':
      return 'Footer Ad of Homepage';
    case 'sidebar':
      return 'Sidebar Sticky Ad';
    default:
      return `Placement: ${slot}`;
  }
}

const LEGACY_DEFAULT_TITLES = new Set([
  'Developer Tools & SaaS Suite',
  'Community Moderation Bot',
  'Top Cloud VPS & Server Hosting',
  'Ultra-Fast Dedicated VPN & Privacy Shield',
  'AI Community Growth & Bot Automation',
  'Verified Global Crypto Exchange & Staking Hub',
  'Nexus Community Advertising & Brand Sponsorships',
  'Join button ad',
  'Adult Creator Network & Streaming Hub',
  'Uncensored Dating & Social Lounge',
]);

export const DEFAULT_ADS: AdPlacement[] = [
  // =========================================================================
  // MAIN DOMAIN (grouplinks.app - target: 'safe_only')
  // =========================================================================
  {
    id: 'ad-header-1',
    title: 'Header Ad of Homepage',
    slot: 'header_top',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'CloudScale Infrastructure',
    bannerText: 'Deploy high-performance Discord & Telegram bot servers with 99.99% uptime and instant SSD storage.',
    imageUrl: '',
    targetUrl: 'https://github.com',
    ctaText: 'Deploy Server Free',
    isActive: true,
    impressions: 48896,
    clicks: 86,
    createdAt: '2026-08-18T10:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-feed-1',
    title: 'In Groups Ad',
    slot: 'feed_native',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'NordProtect Security',
    bannerText: 'Browse chat groups, torrents, and global servers with zero logs, AES-256 encryption, and 10Gbps servers in 110+ countries.',
    imageUrl: '',
    targetUrl: 'https://github.com',
    ctaText: 'Get 70% Off Now',
    isActive: true,
    impressions: 55189,
    clicks: 174,
    createdAt: '2026-08-18T11:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-detail-1',
    title: 'Group Detail Page Ad',
    slot: 'detail_banner',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'AutoBot Growth Suite',
    bannerText: 'Automate welcome messages, AI anti-spam moderation, and invite tracking for WhatsApp & Discord communities.',
    imageUrl: '',
    targetUrl: 'https://github.com',
    ctaText: 'Explore AI Bots',
    isActive: true,
    impressions: 1010,
    clicks: 62,
    createdAt: '2026-08-18T12:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-1787669811177',
    title: 'Join Page Top Ad',
    slot: 'above_join_button',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'Featured Partner',
    bannerText: 'Get exclusive deals and tools for your online community.',
    imageUrl: '',
    targetUrl: 'https://github.com',
    ctaText: 'Learn More',
    isActive: true,
    impressions: 46,
    clicks: 0,
    createdAt: '2026-08-25T14:56:51.177Z',
    code: '',
  },
  {
    id: 'ad-rules-1',
    title: 'Join Page Middle Rules Ad',
    slot: 'rules_banner',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'Apex Trade Global',
    bannerText: 'Join 10M+ traders. Zero-fee spot trading and 12% APY staking on top Web3 crypto assets.',
    imageUrl: '',
    targetUrl: 'https://github.com',
    ctaText: 'Claim $100 Bonus',
    isActive: true,
    impressions: 680,
    clicks: 45,
    createdAt: '2026-08-18T13:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-join-button-1',
    title: 'Join Page Below Ad',
    slot: 'join_button_ad',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'Sponsored Partner',
    bannerText: 'Explore verified developer tools, servers, and high-speed VPN gateways for group chats.',
    imageUrl: '',
    targetUrl: 'https://github.com',
    ctaText: 'Visit Partner',
    isActive: true,
    impressions: 420,
    clicks: 35,
    createdAt: '2026-08-25T06:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-footer-1',
    title: 'Footer Ad of Homepage',
    slot: 'footer_banner',
    target: 'safe_only',
    format: 'banner_image',
    sponsorName: 'Nexus Partner Network',
    bannerText: 'Promote your Discord server, Telegram group, or SaaS product to 500,000+ active group members worldwide.',
    imageUrl: '',
    targetUrl: '/ad',
    ctaText: 'Advertise With Us',
    isActive: true,
    impressions: 48592,
    clicks: 94,
    createdAt: '2026-08-18T14:00:00.000Z',
    code: '',
  },

  // =========================================================================
  // ADULT SUBDOMAIN (adult.grouplinks.app - target: 'adult_only')
  // =========================================================================
  {
    id: 'ad-adult-header-1',
    title: 'Header Ad of Homepage (Adult 18+)',
    slot: 'header_top',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Exclusive Creators 18+',
    bannerText: 'Discover top-tier verified adult content creators, live cams, and exclusive community rooms.',
    imageUrl: '',
    targetUrl: 'https://adult.grouplinks.app',
    ctaText: 'Explore VIP Creators',
    isActive: true,
    impressions: 1250,
    clicks: 42,
    createdAt: '2026-08-28T10:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-adult-feed-1',
    title: 'In Groups Ad (Adult 18+)',
    slot: 'feed_native',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Adult Connect Global',
    bannerText: 'Join active verified singles and adult social chatrooms with instant video and private messaging.',
    imageUrl: '',
    targetUrl: 'https://adult.grouplinks.app',
    ctaText: 'Join Live Chat',
    isActive: true,
    impressions: 3400,
    clicks: 110,
    createdAt: '2026-08-28T11:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-adult-detail-1',
    title: 'Group Detail Page Ad (Adult 18+)',
    slot: 'detail_banner',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Adult Network Partner',
    bannerText: 'Explore verified 18+ communities, private groups, and exclusive creator channels.',
    imageUrl: '',
    targetUrl: 'https://adult.grouplinks.app',
    ctaText: 'Explore Channels',
    isActive: true,
    impressions: 840,
    clicks: 29,
    createdAt: '2026-08-28T12:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-adult-join-top-1',
    title: 'Join Page Top Ad (Adult 18+)',
    slot: 'above_join_button',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Adult VIP Partner',
    bannerText: 'Top banner above the 18+ group join & guidelines page.',
    imageUrl: '',
    targetUrl: 'https://adult.grouplinks.app',
    ctaText: 'View Offer',
    isActive: true,
    impressions: 620,
    clicks: 24,
    createdAt: '2026-08-28T13:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-adult-rules-1',
    title: 'Join Page Middle Rules Ad (Adult 18+)',
    slot: 'rules_banner',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Adult Safety & Privacy Partner',
    bannerText: 'Browse 18+ groups privately with encrypted VPN protection and anonymous access.',
    imageUrl: '',
    targetUrl: 'https://adult.grouplinks.app',
    ctaText: 'Enable Privacy',
    isActive: true,
    impressions: 510,
    clicks: 19,
    createdAt: '2026-08-28T14:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-adult-join-below-1',
    title: 'Join Page Below Ad (Adult 18+)',
    slot: 'join_button_ad',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Adult Direct Sponsor',
    bannerText: 'Placement directly below the final Join Group button on 18+ pages.',
    imageUrl: '',
    targetUrl: 'https://adult.grouplinks.app',
    ctaText: 'Visit Partner',
    isActive: true,
    impressions: 490,
    clicks: 21,
    createdAt: '2026-08-28T15:00:00.000Z',
    code: '',
  },
  {
    id: 'ad-adult-footer-1',
    title: 'Footer Ad of Homepage (Adult 18+)',
    slot: 'footer_banner',
    target: 'adult_only',
    format: 'banner_image',
    sponsorName: 'Adult Directory Sponsorships',
    bannerText: 'Promote your 18+ Telegram channel, Discord server, or creator page on adult.grouplinks.app.',
    imageUrl: '',
    targetUrl: '/ad',
    ctaText: 'Advertise 18+',
    isActive: true,
    impressions: 1120,
    clicks: 38,
    createdAt: '2026-08-28T16:00:00.000Z',
    code: '',
  },
];

export function getStoredAds(): AdPlacement[] {
  if (typeof window === 'undefined') return DEFAULT_ADS;
  try {
    const raw = localStorage.getItem(ADS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const defaultMap = new Map(DEFAULT_ADS.map(d => [d.id, d]));
        let didMigrate = false;

        // Remove legacy duplicate rules banner ('ad-1787667252094') if unedited and upgrade legacy default titles to clear location titles
        const upgraded: AdPlacement[] = [];
        for (const item of parsed as AdPlacement[]) {
          if (item.id === 'ad-1787667252094' && !item.code && LEGACY_DEFAULT_TITLES.has(item.title)) {
            didMigrate = true;
            continue;
          }
          const matchingDefault = defaultMap.get(item.id);
          if (matchingDefault && LEGACY_DEFAULT_TITLES.has(item.title)) {
            upgraded.push({
              ...item,
              title: matchingDefault.title,
            });
            didMigrate = true;
          } else {
            upgraded.push(item);
          }
        }

        const existingIds = new Set(upgraded.map((a: AdPlacement) => a.id));
        const missingDefaults = DEFAULT_ADS.filter(def => !existingIds.has(def.id));
        if (missingDefaults.length > 0 || didMigrate) {
          const merged = [...upgraded, ...missingDefaults];
          try {
            localStorage.setItem(ADS_STORAGE_KEY, JSON.stringify(merged));
          } catch {}
          return merged;
        }
        return upgraded;
      }
    }
  } catch (err) {
    console.warn('Failed to load ads from storage:', err);
  }
  return DEFAULT_ADS;
}

export function saveStoredAds(ads: AdPlacement[], notifyListeners: boolean = true): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ADS_STORAGE_KEY, JSON.stringify(ads));
    if (notifyListeners) {
      window.dispatchEvent(new CustomEvent('nexus_ads_visibility_changed', { detail: { ads } }));
    }
  } catch (err) {
    console.warn('Failed to save ads to storage:', err);
  }
}

/**
 * Check if ads are globally enabled by Admin
 */
export function isGlobalAdsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(GLOBAL_ADS_VISIBILITY_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setGlobalAdsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GLOBAL_ADS_VISIBILITY_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('nexus_ads_visibility_changed', { detail: { global: enabled } }));
  } catch (err) {
    console.warn('Error saving global ads state:', err);
  }
}

/**
 * Check if ads are visible to the user (Client-side toggle preference)
 */
export function isUserAdsVisible(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(USER_ADS_VISIBILITY_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setUserAdsVisible(visible: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(USER_ADS_VISIBILITY_KEY, visible ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('nexus_ads_visibility_changed', { detail: { user: visible } }));
  } catch (err) {
    console.warn('Error saving user ads state:', err);
  }
}

export function getActiveAdsForSlot(
  slot: AdSlot, 
  isCurrentContextSafe: boolean = true
): AdPlacement[] {
  // If globally disabled by admin or toggled off by user, return empty
  if (!isGlobalAdsEnabled() || !isUserAdsVisible()) {
    return [];
  }

  const normalizedSlot = slot === 'footer' ? 'footer_banner' : slot;
  const ads = getStoredAds();
  return ads.filter(ad => {
    if (!ad.isActive) return false;
    const adNormalizedSlot = ad.slot === 'footer' ? 'footer_banner' : ad.slot;
    if (adNormalizedSlot !== normalizedSlot) return false;

    // Granular Targeting Rules:
    // 1. safe_only: Only show in safe, non-adult contexts
    if (ad.target === 'safe_only' && !isCurrentContextSafe) {
      return false;
    }
    // 2. adult_only: Only show in adult / 18+ contexts
    if (ad.target === 'adult_only' && isCurrentContextSafe) {
      return false;
    }
    // 3. 'all' / 'everywhere': Show across all contexts
    return true;
  });
}

export function trackAdClick(adId: string): void {
  const ads = getStoredAds();
  const updated = ads.map(a => {
    if (a.id === adId) {
      return { ...a, clicks: (a.clicks || 0) + 1 };
    }
    return a;
  });
  saveStoredAds(updated, false);
}

export function trackAdImpression(adId: string): void {
  const ads = getStoredAds();
  const updated = ads.map(a => {
    if (a.id === adId) {
      return { ...a, impressions: (a.impressions || 0) + 1 };
    }
    return a;
  });
  saveStoredAds(updated, false);
}
