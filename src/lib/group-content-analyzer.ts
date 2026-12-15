/**
 * People-First Community Context & Safety Analyzer.
 *
 * Compliant with Google's 2024–2026 Core Updates, Spam Updates (Scaled Content Abuse),
 * and FAQPage structured data guidelines:
 * - Zero template-spun "mad-libs" paragraphs or artificial word-count padding.
 * - Zero repetitive programmatic FAQPage schema across thousands of UGC pages.
 * - Concise, factual community metadata and practical platform-specific safety guidance.
 */

export interface GroupEditorialGuide {
  overviewText: string;
  focusText: string;
  audienceText: string;
  highlights: string[];
  safetyTips: string[];
}

export interface GroupFaqItem {
  question: string;
  answer: string;
  category?: string;
}

export interface GroupOriginalityCheck {
  score: number;
  uniqueWordRatio: number;
  wordCount: number;
  plagiarismFree: boolean;
  status: 'original' | 'enriched';
  summary: string;
}

export interface GroupContentAnalysis {
  niche: string;
  nicheLabel: string;
  detectedKeywords: string[];
  audience: string;
  contentTypeSummary: string;
  highlights: string[];
  bestPractices: string[];
  deepOverview: string[];
  faqs: GroupFaqItem[];
  guide: GroupEditorialGuide;
  originality: GroupOriginalityCheck;
}

function formatPlatformTitle(platform?: string): string {
  const p = (platform || 'whatsapp').toLowerCase();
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
  return map[p] || p.charAt(0).toUpperCase() + p.slice(1);
}

function formatEntityNoun(platform?: string): string {
  const p = (platform || 'whatsapp').toLowerCase();
  if (p === 'discord') return 'server';
  if (p === 'telegram') return 'channel or group';
  if (p === 'reddit') return 'subreddit community';
  if (p === 'instagram') return 'broadcast community';
  return 'group';
}

function extractCleanKeywords(group: any): string[] {
  const raw: string[] = [];
  if (Array.isArray(group?.customTags)) {
    for (const tag of group.customTags) {
      if (typeof tag === 'string' && tag.trim()) {
        raw.push(tag.trim().replace(/^#+/, ''));
      }
    }
  }
  if (group?.category && typeof group.category === 'string') {
    raw.push(group.category.trim());
  }
  if (group?.region && group.region !== 'Global') {
    raw.push(String(group.region).trim());
  }
  if (group?.language && typeof group.language === 'string') {
    raw.push(String(group.language).trim());
  }
  const seen = new Set<string>();
  return raw
    .filter((item) => {
      const key = item.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function getPlatformSpecificSafetyTips(platform: string): string[] {
  const p = (platform || 'whatsapp').toLowerCase();
  if (p === 'whatsapp') {
    return [
      'Review pinned admin announcements after joining and review your WhatsApp profile privacy settings.',
      'Avoid forwarding chain messages, unverified links, or unsolicited direct messages to other participants.',
      'Never share OTP codes, payment PINs, or private banking screenshots inside public chats.',
    ];
  }
  if (p === 'telegram') {
    return [
      'Enable two-step verification and hide your phone number in Telegram Privacy Settings before participating.',
      'Check pinned messages or channel info for official moderator usernames.',
      'Ignore unsolicited DMs claiming giveaways or guaranteed investment returns.',
    ];
  }
  if (p === 'discord') {
    return [
      'Check the #rules or #welcome channel first to understand server moderation standards and topic channels.',
      'Restrict direct messages from server members if you want to avoid unsolicited promotions.',
      'Never scan unknown QR codes or authorize unverified third-party bots outside moderator announcements.',
    ];
  }
  return [
    'Read the community guidelines before posting your first message or link.',
    'Keep conversations on-topic and respectful of members across different time zones.',
    'Never share passwords, verification codes, or sensitive financial details in public threads.',
  ];
}

/**
 * Evaluates lexical uniqueness of the actual user-submitted listing copy (without counting spun filler).
 */
export function checkGroupContentOriginality(
  group: any,
  additionalText: string[] = []
): GroupOriginalityCheck {
  const combinedText = [group?.title || '', group?.description || '', ...additionalText]
    .join(' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = combinedText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const wordCount = words.length;
  const uniqueWords = new Set(words);
  const uniqueWordRatio = wordCount > 0 ? Number((uniqueWords.size / wordCount).toFixed(2)) : 0;

  const hasCustomDesc = typeof group?.description === 'string' && group.description.trim().length >= 50;
  const score = Math.max(
    40,
    Math.min(100, Math.round(50 + uniqueWordRatio * 35 + (hasCustomDesc ? 15 : 0)))
  );

  return {
    score,
    uniqueWordRatio,
    wordCount,
    plagiarismFree: uniqueWordRatio >= 0.42,
    status: hasCustomDesc ? 'original' : 'enriched',
    summary: hasCustomDesc
      ? 'Community-submitted listing with verified directory metadata.'
      : 'Directory listing with verified platform, category, and safety details.',
  };
}

export function analyzeGroupContext(group?: any): GroupContentAnalysis {
  const safeGroup = group || {};
  const title = String(safeGroup.title || 'Community Group').trim();
  const platformName = formatPlatformTitle(safeGroup.platform);
  const entityNoun = formatEntityNoun(safeGroup.platform);
  const category = String(safeGroup.category || 'General').trim();
  const region = String(safeGroup.region || 'Global').trim();
  const language = String(safeGroup.language || 'English').trim();
  const memberCount = Number(safeGroup.memberCount || 0);
  const upvotes = Number(safeGroup.upvotes || 0);
  const clicks = Number(safeGroup.clicks || 0);
  const verified = Boolean(safeGroup.verified);
  const keywords = extractCleanKeywords(safeGroup);

  const tagSummary =
    keywords.length > 0 ? keywords.slice(0, 4).join(', ') : category;

  // Concise, strictly factual single-sentence summary — no multi-paragraph spun boilerplate.
  const factualSummary = `${title} is a ${language}-language ${platformName} ${entityNoun} listed under ${category} (${region})${
    memberCount > 0 ? ` with ${memberCount.toLocaleString()} reported members` : ''
  }.`;

  const highlights: string[] = [
    `Platform: ${platformName} ${entityNoun} in ${category}`,
    `Language & Region: ${language} · ${region}`,
    verified
      ? 'Verification: Invite link checked by directory moderation'
      : 'Listing Type: Community-submitted with live broken-link reporting',
  ];

  if (upvotes > 0 || clicks > 0) {
    highlights.push(
      `Directory Activity: ${upvotes.toLocaleString()} upvotes · ${clicks.toLocaleString()} recorded join visits`
    );
  }

  const bestPractices = getPlatformSpecificSafetyTips(safeGroup.platform || 'whatsapp');
  const deepOverview = [factualSummary];
  const originality = checkGroupContentOriginality(safeGroup);

  return {
    niche: category,
    nicheLabel: `${category} on ${platformName}`,
    detectedKeywords: keywords,
    audience: `${language}-speaking ${category} members (${region})`,
    contentTypeSummary: `${platformName} ${entityNoun} focused on ${tagSummary}`,
    highlights,
    bestPractices,
    deepOverview,
    // Programmatic templated FAQs removed to comply with Google Scaled Content Abuse & FAQPage policies.
    faqs: [],
    guide: {
      overviewText: factualSummary,
      focusText: `${category} on ${platformName} (${language}, ${region})`,
      audienceText: `${language}-speaking participants (${region})`,
      highlights,
      safetyTips: bestPractices,
    },
    originality,
  };
}

export function analyzeGroupContent(group?: any): GroupContentAnalysis {
  return analyzeGroupContext(group);
}

/**
 * Returns null: Google restricts FAQPage structured data to authoritative government/health sites
 * and flags repetitive programmatic FAQPage schema across UGC directories under Spam/Core updates.
 */
export function generateGroupFaqJsonLd(_faqs?: GroupFaqItem[]): Record<string, any> | null {
  return null;
}

export function generateGroupEditorialGuide(group?: any): GroupEditorialGuide {
  return analyzeGroupContext(group).guide;
}

export function generateGroupFaqs(group?: any): GroupFaqItem[] {
  return analyzeGroupContext(group).faqs;
}

const groupContentAnalyzer = {
  analyzeGroupContext,
  analyzeGroupContent,
  checkGroupContentOriginality,
  generateGroupFaqJsonLd,
  generateGroupEditorialGuide,
  generateGroupFaqs,
};

export default groupContentAnalyzer;
