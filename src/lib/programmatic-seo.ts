import { Group, Platform, Category } from '@/src/types';
import { getSiteUrl } from '@/src/lib/rank';
import { SEOManager } from '@/src/lib/seo-manager';
import { getSeoSettings } from '@/src/lib/seo-settings';
import { evaluateTaxonomyIndexability } from '@/src/lib/google-quality-gate';
import { getGroupUrlPath } from '@/src/utils/helpers';
import { 
  PLATFORM_DISPLAY_NAMES, 
  PLATFORM_CANONICAL_HUBS, 
  CategoryDefinition,
  CATEGORY_BY_NAME,
} from '@/src/lib/taxonomy';

export const CURRENT_YEAR = new Date().getFullYear();

export interface SeoHubCopy {
  h1: string;
  badge: string;
  introParagraphs: string[];
  totalGroupsCount: number;
  totalMembersCount: number;
}

export interface SeoMetadataConfig {
  title: string;
  description: string;
  pathname: string;
  noIndex?: boolean;
  canonicalUrl?: string;
  keywords?: string[];
}

/**
 * Generates programmatic copy for Platform Hubs (/telegram-channels, /whatsapp-groups, etc.)
 */
export function getPlatformHubCopy(
  platform: Platform,
  groups: Group[] = []
): SeoHubCopy {
  const platformName = PLATFORM_DISPLAY_NAMES[platform] || 'Community';
  const totalCount = groups.length;
  const totalMembers = groups.reduce((acc, g) => acc + (g.memberCount || 0), 0);
  const memberFragment = totalMembers > 0 ? ` representing ${totalMembers.toLocaleString()} reported members` : '';

  return {
    h1: `Active ${platformName} Directory (${CURRENT_YEAR})`,
    badge: 'Community Moderated • Live Directory',
    introParagraphs: [
      `Browse ${totalCount} active ${platformName} communities${memberFragment} across Technology, Gaming, Education, Business, Movies, and regional topics on GroupLinks.`,
      `Invite links are monitored for connectivity and community reports so you can evaluate real member engagement before joining.`,
    ],
    totalGroupsCount: totalCount,
    totalMembersCount: totalMembers,
  };
}

/**
 * Generates programmatic copy for Topical Category Hubs (/categories/:slug)
 */
export function getCategoryHubCopy(
  category: Category,
  groups: Group[] = []
): SeoHubCopy {
  const catDef = CATEGORY_BY_NAME.get(category.toLowerCase());
  const categoryName = catDef ? catDef.name : category;
  const totalCount = groups.length;
  const totalMembers = groups.reduce((acc, g) => acc + (g.memberCount || 0), 0);
  const memberFragment = totalMembers > 0 ? ` with ${totalMembers.toLocaleString()} reported members` : '';

  return {
    h1: `${categoryName} Groups & Communities`,
    badge: 'Multi-Platform Directory',
    introParagraphs: [
      `Explore ${totalCount} active ${categoryName} communities${memberFragment} across WhatsApp, Telegram, Discord, Reddit, Signal, and Facebook.`,
      `Filter by platform, language, or region to find active discussions that match your interests.`,
    ],
    totalGroupsCount: totalCount,
    totalMembersCount: totalMembers,
  };
}

/**
 * Generates programmatic copy for Combination Explore Hubs (/explore/:platform-:category-slug)
 */
export function getExploreHubCopy(
  platform: Platform,
  categoryDef: CategoryDefinition,
  groups: Group[] = []
): SeoHubCopy {
  const platformName = PLATFORM_DISPLAY_NAMES[platform] || 'Community';
  const categoryName = categoryDef.name;
  const totalCount = groups.length;
  const totalMembers = groups.reduce((acc, g) => acc + (g.memberCount || 0), 0);
  const memberFragment = totalMembers > 0 ? ` (${totalMembers.toLocaleString()} reported members)` : '';

  return {
    h1: `${categoryName} ${platformName} Directory`,
    badge: 'Updated Daily',
    introParagraphs: [
      `Browse ${totalCount} active ${categoryName} ${platformName} communities${memberFragment} on GroupLinks.`,
      `Compare group descriptions, spoken languages, and community ratings before opening an external invite link.`,
    ],
    totalGroupsCount: totalCount,
    totalMembersCount: totalMembers,
  };
}

/**
 * Builds Platform Hub Metadata using customizable SEO templates
 */
export function buildPlatformHubMetadata(platform: Platform): SeoMetadataConfig {
  const platformName = PLATFORM_DISPLAY_NAMES[platform] || 'Community';
  const pathname = PLATFORM_CANONICAL_HUBS[platform] || `/${platform}-groups`;
  const resolved = SEOManager.resolvePlatform(platform);

  return {
    title: resolved.title,
    description: resolved.description,
    pathname,
    keywords: [
      `${platformName} directory`,
      `${platformName} groups ${CURRENT_YEAR}`,
      `${platformName} channels`,
      `active ${platformName} links`,
      `join ${platformName} communities`
    ],
  };
}

/**
 * Builds Category Hub Metadata using customizable SEO templates
 */
export function buildCategoryHubMetadata(category: Category, slug: string): SeoMetadataConfig {
  const catDef = CATEGORY_BY_NAME.get(category.toLowerCase());
  const categoryName = catDef ? catDef.name : category;
  const resolved = SEOManager.resolveCategory(categoryName);

  return {
    title: resolved.title,
    description: resolved.description,
    pathname: `/categories/${slug}`,
    keywords: [
      `${categoryName} groups`,
      `${categoryName} communities`,
      `best ${categoryName} chat links`,
      `${categoryName} WhatsApp and Telegram`,
      `${categoryName} online groups ${CURRENT_YEAR}`
    ],
  };
}

/**
 * Builds Explore Combination Metadata using customizable SEO templates & Threshold rule
 */
export function buildExploreHubMetadata(
  platform: Platform,
  categoryDef: CategoryDefinition,
  activeCount: number
): SeoMetadataConfig {
  const platformName = PLATFORM_DISPLAY_NAMES[platform] || 'Community';
  const categoryName = categoryDef.name;
  const canonicalExploreSlug = `${platform}-${categoryDef.slug}`;
  const seoSettings = getSeoSettings();
  // Enforce Google Scaled Content Abuse threshold for programmatic platform×category hubs
  const isIndexed = evaluateTaxonomyIndexability('explore', activeCount, {
    minExploreCount: seoSettings.exploreMinIndexCount,
  });
  const resolved = SEOManager.resolveExplore(platform, categoryName, activeCount, seoSettings);

  return {
    title: resolved.title,
    description: resolved.description,
    pathname: `/explore/${canonicalExploreSlug}`,
    noIndex: !isIndexed,
    canonicalUrl: `${getSiteUrl().replace(/\/+$/, '')}/explore/${canonicalExploreSlug}`,
  };
}


/**
 * Schema JSON-LD Generator for ItemList (top 10-15 groups on hub)
 */
export function generateItemListJsonLd(
  pageName: string,
  pageUrl: string,
  groups: Group[],
  maxItems = 15
) {
  const baseUrl = getSiteUrl().replace(/\/+$/, '');
  const topGroups = groups.slice(0, maxItems);

  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: pageName,
    url: `${baseUrl}${pageUrl}`,
    numberOfItems: topGroups.length,
    itemListElement: topGroups.map((group, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: group.title,
      description: group.metaDescription || group.description,
      url: `${baseUrl}${getGroupUrlPath(group)}`,
      image: group.imageUrl,
    })),
  };
}

/**
 * Schema JSON-LD Generator for WebSite with SearchAction
 */
export function generateWebSiteJsonLd() {
  const baseUrl = getSiteUrl().replace(/\/+$/, '');

  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'GroupLinks',
    url: baseUrl,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${baseUrl}/?search={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export { generateBreadcrumbsJsonLd } from '@/src/lib/rank';
