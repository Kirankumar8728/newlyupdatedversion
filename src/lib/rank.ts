import { Metadata } from 'next';
import { Group } from '@/src/types';
import { getGroupUrlPath } from '@/src/utils/helpers';
import { getSeoSettings } from '@/src/lib/seo-settings';

export const SITE_NAME = 'Group Links';
export const SITE_TAGLINE = 'Social Community & Group Link Hub';
export const DEFAULT_OG_IMAGE = '/og-image.png';

/**
 * Returns the normalized canonical site URL from environment configuration.
 * Reads with priority: SITE_URL -> NEXT_PUBLIC_SITE_URL -> PUBLIC_SITE_URL -> VERCEL_URL -> default fallback.
 * Ensures the returned URL has a valid protocol and no trailing slash.
 */
export function getSiteUrl(): string {
  const raw =
    process.env.SITE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.PUBLIC_SITE_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    'https://grouplinks.app';

  let cleaned = raw.trim();
  if (!cleaned.startsWith('http://') && !cleaned.startsWith('https://')) {
    cleaned = `https://${cleaned}`;
  }
  // Strip trailing slash for consistency
  return cleaned.replace(/\/+$/, '');
}

/**
 * Validates and ensures that a URL or relative path is formatted as a strict,
 * absolute canonical URL matching the protocol and domain convention defined in SITE_URL.
 * 
 * - Ensures absolute URL format (https://... or http://...)
 * - Enforces the protocol and host from getSiteUrl()
 * - Resolves relative paths (e.g., "/whatsapp-groups" or "about") to absolute URLs
 * - Normalizes duplicate slashes and strips trailing slashes for non-root paths
 */
export function ensureAbsoluteCanonicalUrl(inputUrlOrPath: string = ''): string {
  const siteUrl = getSiteUrl();
  const siteUrlObj = new URL(siteUrl);

  if (!inputUrlOrPath || inputUrlOrPath.trim() === '' || inputUrlOrPath.trim() === '/') {
    return siteUrl;
  }

  const trimmed = inputUrlOrPath.trim();

  let pathname = '';
  let search = '';
  let hash = '';

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      pathname = parsed.pathname;
      search = parsed.search;
      hash = parsed.hash;
    } catch {
      pathname = trimmed.replace(/^https?:\/\/[^/]+/, '');
    }
  } else {
    // Relative path or path with query/hash
    const [pathAndQuery, hashPart] = trimmed.split('#');
    const [pathPart, queryPart] = (pathAndQuery || '').split('?');
    pathname = pathPart || '';
    search = queryPart ? `?${queryPart}` : '';
    hash = hashPart ? `#${hashPart}` : '';
  }

  // Ensure leading slash and clean double slashes in path
  const normalizedPath = `/${pathname.replace(/^\/+/, '').replace(/\/+/g, '/')}`;
  // Strip trailing slash unless it's just root '/'
  const cleanPath = normalizedPath === '/' ? '' : normalizedPath.replace(/\/+$/, '');

  // Reconstruct with enforced protocol & host from SITE_URL
  const finalOrigin = siteUrlObj.origin;
  return `${finalOrigin}${cleanPath}${search}${hash}`;
}

/**
 * Builds a standardized canonical URL with protocol/domain enforced from SITE_URL.
 */
export function buildCanonicalUrl(pathnameOrUrl: string = ''): string {
  return ensureAbsoluteCanonicalUrl(pathnameOrUrl);
}

export interface PageMetadataProps {
  title: string;
  description: string;
  pathname?: string;
  canonicalUrl?: string;
  ogImage?: string;
  imageUrl?: string;
  noIndex?: boolean;
  noindex?: boolean;
  type?: 'website' | 'article';
  keywords?: string[];
  rawTitle?: boolean;
}

/**
 * Builds standard Next.js Metadata object with strict absolute canonical URLs,
 * OpenGraph, Twitter card tags, and robots directives using dynamic SeoSettings.
 */
export function buildPageMetadata({
  title,
  description,
  pathname,
  canonicalUrl,
  ogImage,
  imageUrl,
  noIndex = false,
  noindex = false,
  type = 'website',
  keywords = [],
  rawTitle = false,
}: PageMetadataProps): Metadata {
  const seoSettings = getSeoSettings();
  const siteUrl = getSiteUrl();
  const siteName = seoSettings.siteName || SITE_NAME;
  const separator = seoSettings.titleSeparator || '|';
  const rawImage = imageUrl || ogImage || seoSettings.defaultOgImage || DEFAULT_OG_IMAGE;

  // Ensure image URL is absolute
  const absoluteImage =
    rawImage.startsWith('http://') || rawImage.startsWith('https://')
      ? rawImage
      : `${siteUrl}/${rawImage.replace(/^\/+/, '')}`;

  const isNoIndex = noIndex || noindex || !seoSettings.robotsIndexSite;
  // Ensure canonical URL is always absolute and matches SITE_URL protocol/host
  const canonical = ensureAbsoluteCanonicalUrl(canonicalUrl || pathname || '');

  const pageKeywords = Array.from(
    new Set(
      (Array.isArray(keywords) ? keywords : [])
        .map((k) => (typeof k === 'string' ? k.trim() : ''))
        .filter(Boolean)
    )
  ).slice(0, 8);

  let fullTitle: string;
  if (rawTitle) {
    fullTitle = title.trim();
  } else {
    const cleanTitle = title
      .replace(/(\s*\|\s*(Group\s*Links?|GroupLinks|Social Community & Group Link Hub))+$/gi, '')
      .trim();
    const alreadyHasBrand =
      cleanTitle.toLowerCase().includes(siteName.toLowerCase()) ||
      cleanTitle.toLowerCase().includes('grouplinks');
    fullTitle = alreadyHasBrand ? cleanTitle : `${cleanTitle} ${separator} ${siteName}`;
  }

  const verification: Metadata['verification'] = {};
  if (seoSettings.googleSiteVerification) {
    verification.google = seoSettings.googleSiteVerification;
  }
  if (seoSettings.bingSiteVerification) {
    verification.other = { 'msvalidate.01': seoSettings.bingSiteVerification };
  }

  return {
    title: {
      absolute: fullTitle,
    },
    description,
    ...(pageKeywords.length > 0 ? { keywords: pageKeywords } : {}),
    alternates: {
      canonical,
    },
    ...(Object.keys(verification).length > 0 ? { verification } : {}),
    robots: isNoIndex
      ? {
          index: false,
          follow: true,
        }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-image-preview': 'large',
            'max-snippet': -1,
            'max-video-preview': -1,
          },
        },
    openGraph: {
      type,
      url: canonical,
      siteName,
      title: fullTitle,
      description,
      images: [
        {
          url: absoluteImage.endsWith('/og-image.png')
            ? `${siteUrl}/api/og?type=page&title=${encodeURIComponent(title.slice(0, 90))}&subtitle=${encodeURIComponent(description.slice(0, 140))}`
            : absoluteImage,
          width: 1200,
          height: 630,
          alt: fullTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      ...(seoSettings.twitterHandle ? { site: seoSettings.twitterHandle } : {}),
      title: fullTitle,
      description,
      images: [
        absoluteImage.endsWith('/og-image.png')
          ? `${siteUrl}/api/og?type=page&title=${encodeURIComponent(title.slice(0, 90))}&subtitle=${encodeURIComponent(description.slice(0, 140))}`
          : absoluteImage,
      ],
    },
    metadataBase: new URL(siteUrl),
  };
}

export const generateMetadata = buildPageMetadata;

/**
 * Generates WebSite structured data with SearchAction using SITE_URL
 */
export function generateWebSiteJsonLd() {
  const siteUrl = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: siteUrl,
    description:
      'Discover active WhatsApp groups, Telegram channels, Discord servers and online communities by category, language and region.',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${siteUrl}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

/**
 * Generates E-E-A-T compliant Organization structured data using SITE_URL
 */
export function generateOrganizationJsonLd() {
  const siteUrl = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    alternateName: 'GroupLinks',
    url: siteUrl,
    description:
      'Moderated online directory for discovering active WhatsApp groups, Telegram channels, Discord servers, Reddit communities, and regional social hubs.',
    logo: {
      '@type': 'ImageObject',
      url: `${siteUrl}/logo.png`,
      width: 512,
      height: 512,
    },
    publishingPrinciples: `${siteUrl}/editorial-standards`,
    actionableFeedbackPolicy: `${siteUrl}/report`,
    correctionsPolicy: `${siteUrl}/contact`,
    privacyPolicy: `${siteUrl}/privacy`,
    termsOfService: `${siteUrl}/terms`,
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'editorial and moderation',
      url: `${siteUrl}/contact`,
      availableLanguage: ['English'],
    },
    knowsAbout: [
      'WhatsApp Groups',
      'Telegram Channels',
      'Discord Servers',
      'Reddit Communities',
      'Online Community Safety',
    ],
    sameAs: [
      'https://twitter.com/grouplinks',
      'https://github.com/grouplinks',
    ],
  };
}

/**
 * Generates CollectionPage structured data with absolute canonical URLs
 */
export function generateCollectionPageJsonLd(name: string, description: string, url: string, items: Group[] = []) {
  const siteUrl = getSiteUrl();
  const absoluteCollectionUrl = ensureAbsoluteCanonicalUrl(url);

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description,
    url: absoluteCollectionUrl,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items.slice(0, 30).map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.title,
        description: item.description,
        url: ensureAbsoluteCanonicalUrl(getGroupUrlPath(item)),
        image: item.imageUrl,
      })),
    },
  };
}

export const generateCollectionJsonLd = generateCollectionPageJsonLd;

/**
 * Generates BreadcrumbList structured data with absolute canonical URLs
 */
export function generateBreadcrumbJsonLd(breadcrumbs: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbs.map((bc, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: bc.name,
      item: ensureAbsoluteCanonicalUrl(bc.url),
    })),
  };
}

export const generateBreadcrumbsJsonLd = generateBreadcrumbJsonLd;

/**
 * Generates WebPage and SocialMediaPosting structured data for group detail pages with real factual data.
 * Adheres strictly to guidelines: no fabricated reviews or fake ratings.
 */
export function generateGroupJsonLd(group: Group) {
  const siteUrl = getSiteUrl();
  const groupUrl = ensureAbsoluteCanonicalUrl(getGroupUrlPath(group));
  const rawAuthorProfileUrl = (group.authorProfileUrl || group.authorUrl || '').trim();

  let resolvedAuthorUrl = groupUrl;
  if (rawAuthorProfileUrl) {
    if (rawAuthorProfileUrl.startsWith('/')) {
      resolvedAuthorUrl = ensureAbsoluteCanonicalUrl(rawAuthorProfileUrl);
    } else if (/^https?:\/\//i.test(rawAuthorProfileUrl)) {
      try {
        const parsedAuthorUrl = new URL(rawAuthorProfileUrl);
        const siteHost = new URL(siteUrl).hostname.replace(/^www\./i, '').toLowerCase();
        const authorHost = parsedAuthorUrl.hostname.replace(/^www\./i, '').toLowerCase();
        if (authorHost === siteHost || authorHost === 'grouplinks.app') {
          resolvedAuthorUrl = ensureAbsoluteCanonicalUrl(rawAuthorProfileUrl);
        }
      } catch {
        // Fallback to group canonical URL if author profile URL is malformed
      }
    }
  }

  const discoverImageUrl = `${siteUrl}/api/og?type=group&id=${encodeURIComponent(group.id)}&title=${encodeURIComponent(group.title.slice(0, 90))}&platform=${encodeURIComponent(group.platform || 'other')}&category=${encodeURIComponent(group.category || 'Community')}&members=${Number(group.memberCount) || 0}`;
  const validIconUrl =
    group.imageUrl && (group.imageUrl.startsWith('http://') || group.imageUrl.startsWith('https://'))
      ? group.imageUrl
      : undefined;

  const schemaImages: any[] = [
    {
      '@type': 'ImageObject',
      url: discoverImageUrl,
      width: 1200,
      height: 630,
    },
  ];
  if (validIconUrl) {
    schemaImages.push(validIconUrl);
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: group.title,
    headline: `${group.title} — ${group.platform.toUpperCase()} Community`,
    description: group.description,
    url: groupUrl,
    primaryImageOfPage: {
      '@type': 'ImageObject',
      url: discoverImageUrl,
      width: 1200,
      height: 630,
    },
    image: schemaImages,
    datePublished: group.publishedAt || group.createdAt,
    dateModified: group.updatedAt || group.publishedAt || group.createdAt,
    inLanguage: group.language || 'en',
    keywords: [
      group.title,
      `${group.platform} group`,
      group.category,
      ...(Array.isArray(group.customTags) ? group.customTags : []),
    ]
      .filter(Boolean)
      .join(', '),
    about: [
      { '@type': 'Thing', name: group.category || 'Online Community' },
      { '@type': 'Thing', name: `${group.platform.toUpperCase()} Groups` },
    ],
    author: {
      '@type': 'Person',
      name: group.authorName || 'Group Links Community',
      url: resolvedAuthorUrl,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/pwa-512x512.png`,
        width: 512,
        height: 512,
      },
    },
    mainEntity: {
      '@type': 'SocialMediaPosting',
      headline: group.title,
      articleBody: group.description,
      url: groupUrl,
      image: schemaImages,
      author: {
        '@type': 'Person',
        name: group.authorName || 'Group Links Community',
        url: resolvedAuthorUrl,
      },
      publisher: {
        '@type': 'Organization',
        name: SITE_NAME,
        url: siteUrl,
        logo: {
          '@type': 'ImageObject',
          url: `${siteUrl}/pwa-512x512.png`,
          width: 512,
          height: 512,
        },
      },
      datePublished: group.publishedAt || group.createdAt,
      dateModified: group.updatedAt || group.publishedAt || group.createdAt,
      interactionStatistic: [
        {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/LikeAction',
          userInteractionCount: group.upvotes || 0,
        },
        {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/JoinAction',
          userInteractionCount: group.clicks || 0,
        },
      ],
    },
  };
}

