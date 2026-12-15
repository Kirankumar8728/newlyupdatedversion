/**
 * Google Search Ranking, Anti-Spam & Discover Quality Gate
 *
 * Implements technical compliance with Google Search Status Dashboard ranking updates:
 * - Scaled Content Abuse & Helpful Content (March 2024 – December 2026 Core & Spam Updates)
 * - UGC Spam & Link Spam Policies (March / June / Aug / Sep / Dec 2026 Spam Updates)
 * - Discover Core Update (February 2026 — anti-clickbait, topical depth, quality gating)
 * - Crawl Budget Hygiene (preventing thin programmatic pages & soft-404s from diluting index quality)
 */

export interface GroupQualityInput {
  id?: string;
  title?: string | null;
  description?: string | null;
  platform?: string | null;
  category?: string | null;
  url?: string | null;
  status?: string | null;
  isActive?: boolean | null;
  isExpired?: boolean | null;
  verified?: boolean | null;
  featured?: boolean | null;
  isSticky?: boolean | null;
  isPromoted?: boolean | null;
  memberCount?: number | null;
  upvotes?: number | null;
  clicks?: number | null;
  customTags?: string[] | null;
}

export interface GroupQualityAssessment {
  indexable: boolean;
  discoverEligible: boolean;
  reasons: string[];
}

export type TaxonomyHubType = 'category' | 'tag' | 'country' | 'language' | 'explore';

const BOILERPLATE_DESCRIPTION_PATTERNS: RegExp[] = [
  /^official\s+[a-z0-9\s-]{2,30}\s+community\s+for\b/i,
  /^join\s+(?:the\s+)?(?:verified\s+)?.*?\b(?:group|channel|server|community)\s+on\s+[a-z]+\.?$/i,
  /^contract\s*[:=]\s*0x[a-f0-9]{20,}/i,
  /^0x[a-f0-9]{30,}$/i,
  /^https?:\/\/\S+$/i,
  /^@[a-z0-9_]{3,}$/i,
  /^(?:n\/a|none|no description|test|testing|hello|hi|welcome|\.+|-+)$/i,
];

const SPAM_SIGNAL_PATTERNS: RegExp[] = [
  /\b(?:free\s+nitro\s+generator|hacked\s+accounts?|cc\s+dumps?|cvv\s+shop|carding\s+method|fullz\s+for\s+sale|buy\s+fake\s+passport|guaranteed\s+1000x\s+profit|double\s+your\s+(?:btc|bitcoin|usdt))\b/i,
];

function stripUrlsAndSymbols(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countMeaningfulWords(text: string): number {
  const cleaned = stripUrlsAndSymbols(text);
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter((w) => w.length >= 2).length;
}

/**
 * Evaluates whether a group listing meets Google's Core & Spam standards for Search indexing
 * and Google Discover eligibility. Thin, boilerplate, expired, or low-signal UGC listings
 * remain accessible to visitors (follow) but are marked `noindex` and kept out of sitemaps
 * and RSS Discover feeds so they never trigger Scaled Content Abuse or site-wide demotions.
 */
export function evaluateGroupIndexability(group?: GroupQualityInput | null): GroupQualityAssessment {
  if (!group) {
    return { indexable: false, discoverEligible: false, reasons: ['missing_group'] };
  }

  const reasons: string[] = [];

  if (group.isExpired || group.isActive === false) {
    reasons.push('inactive_or_expired');
  }
  if (group.status && group.status !== 'approved') {
    reasons.push('unapproved_status');
  }

  const title = String(group.title || '').trim();
  const description = String(group.description || '').trim();
  const cleanTitle = stripUrlsAndSymbols(title);

  if (cleanTitle.length < 3) {
    reasons.push('thin_or_invalid_title');
  }

  const descWordCount = countMeaningfulWords(description);
  const isBoilerplate = BOILERPLATE_DESCRIPTION_PATTERNS.some((pattern) => pattern.test(description));

  if (!description || description.length < 28 || descWordCount < 5) {
    reasons.push('thin_description');
  } else if (isBoilerplate) {
    reasons.push('boilerplate_description');
  }

  const combined = `${title} ${description}`;
  if (SPAM_SIGNAL_PATTERNS.some((pattern) => pattern.test(combined))) {
    reasons.push('spam_pattern_detected');
  }

  const indexable = reasons.length === 0;

  // February 2026 Discover Core Update: stricter bar for Discover RSS syndication
  const isAllCapsClickbait =
    title.length >= 12 &&
    title === title.toUpperCase() &&
    /[A-Z]{6,}/.test(title);
  const hasExcessivePunctuation = /[!?]{3,}/.test(title);
  const discoverEligible =
    indexable &&
    description.length >= 60 &&
    descWordCount >= 10 &&
    !isAllCapsClickbait &&
    !hasExcessivePunctuation;

  return {
    indexable,
    discoverEligible,
    reasons,
  };
}

/**
 * Minimum active-listing thresholds for programmatic taxonomy & combination hubs.
 * Prevents thin/empty tag, country, language, and explore pages from causing
 * Scaled Content Abuse penalties and wasting Googlebot crawl budget.
 */
export function evaluateTaxonomyIndexability(
  type: TaxonomyHubType,
  activeCount: number,
  options?: { minExploreCount?: number }
): boolean {
  const safeCount = Math.max(0, Number(activeCount) || 0);
  switch (type) {
    case 'category':
      return safeCount >= 1;
    case 'tag':
      return safeCount >= 3;
    case 'country':
      return safeCount >= 3;
    case 'language':
      return safeCount >= 3;
    case 'explore': {
      const minCount = Math.max(3, Number(options?.minExploreCount) || 5);
      return safeCount >= minCount;
    }
    default:
      return safeCount >= 3;
  }
}

/**
 * Normalizes titles for Discover / RSS feeds per the February 2026 Discover Core Update:
 * avoids clickbait punctuation, excessive ALL-CAPS shouting, and redundant noise.
 */
export function sanitizeDiscoverTitle(rawTitle: string): string {
  let cleaned = String(rawTitle || '')
    .replace(/\s+/g, ' ')
    .replace(/[!]{2,}/g, '!')
    .replace(/[?]{2,}/g, '?')
    .replace(/^[\s\-|•:]+|[\s\-|•:]+$/g, '')
    .trim();

  if (cleaned.length >= 12 && cleaned === cleaned.toUpperCase() && /[A-Z]{6,}/.test(cleaned)) {
    cleaned = cleaned
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }

  return cleaned || 'Community Listing';
}

/**
 * Strict Google Link Spam Policy `rel` attributes for outbound UGC & paid/promoted links.
 * - Promoted / paid / sticky links MUST carry `sponsored` + `ugc` + `nofollow`
 * - Standard user-submitted group invite links MUST carry `ugc` + `nofollow`
 */
export function getOutboundLinkRel(options?: { isSponsored?: boolean }): string {
  if (options?.isSponsored) {
    return 'sponsored ugc nofollow noopener noreferrer';
  }
  return 'ugc nofollow noopener noreferrer';
}
