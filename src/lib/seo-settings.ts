import fs from 'fs';
import path from 'path';
import { getContentSettings, updateContentSettings } from './content-settings';

export interface SeoSettings {
  // Global SEO Branding & Indexing
  siteName: string;
  titleSeparator: string;
  defaultOgImage: string;
  defaultKeywords: string[];
  robotsIndexSite: boolean;
  exploreMinIndexCount: number;
  googleSiteVerification: string;
  bingSiteVerification: string;
  twitterHandle: string;

  // Homepage SEO
  homeTitle: string;
  homeDescription: string;

  // Dynamic Title & Description Templates
  groupTitleTemplate: string;
  groupDescriptionTemplate: string;

  tagTitleTemplate: string;
  tagDescriptionTemplate: string;

  categoryTitleTemplate: string;
  categoryDescriptionTemplate: string;

  platformTitleTemplate: string;
  platformDescriptionTemplate: string;

  countryTitleTemplate: string;
  countryDescriptionTemplate: string;

  languageTitleTemplate: string;
  languageDescriptionTemplate: string;

  exploreTitleTemplate: string;
  exploreDescriptionTemplate: string;

  blogTitleTemplate: string;
  blogDescriptionTemplate: string;

  updatedAt: string;
  updatedBy: string;
}

export interface TrackedSeoKeyword {
  id: string;
  keyword: string;
  targetUrl: string;
  gscPosition: number | null;
  previousPosition: number | null;
  gscClicks: number;
  gscImpressions: number;
  notes: string;
  updatedAt: string;
}

export function getDefaultSeoSettings(): SeoSettings {
  return {
    siteName: 'Group Links',
    titleSeparator: '|',
    defaultOgImage: '/og-image.png',
    defaultKeywords: [
      'WhatsApp group links',
      'Telegram channels',
      'Discord servers',
      'Instagram groups',
      'Signal groups',
      'Facebook groups',
      'Reddit communities',
      'Snapchat groups',
      'social community directory',
      'verified group invite links',
    ],
    robotsIndexSite: true,
    exploreMinIndexCount: 5,
    googleSiteVerification: '',
    bingSiteVerification: '',
    twitterHandle: '@grouplinks',

    homeTitle: 'Active WhatsApp, Telegram & Discord Groups | {site_name}',
    homeDescription:
      'Join verified WhatsApp group links, Telegram channels, Discord servers, and online communities by category, language, and country on {site_name}.',

    groupTitleTemplate: '{group_title} — {platform_label} ({category}) | {site_name}',
    groupDescriptionTemplate: '{group_description}',

    tagTitleTemplate: '{tag} Groups & Communities ({year}) | {site_name}',
    tagDescriptionTemplate:
      'Discover and join active {tag} groups and communities across WhatsApp, Telegram, Discord, Signal, Facebook, and Reddit on {site_name}.',

    categoryTitleTemplate: 'Best {category} Groups & Communities ({year}) | {site_name}',
    categoryDescriptionTemplate:
      'Discover top {category} groups across WhatsApp, Telegram, Discord, and Reddit. Browse verified invite links on {site_name}.',

    platformTitleTemplate: 'Active {platform_label} Directory ({year}) | {site_name}',
    platformDescriptionTemplate:
      'Browse verified {platform_label} invite links. Filter by category, language, and member count on {site_name}.',

    countryTitleTemplate: '{country} Groups & Communities ({year}) | {site_name}',
    countryDescriptionTemplate:
      'Discover and join active {country} groups and local communities across WhatsApp, Telegram, Discord, Signal, Facebook, and Reddit.',

    languageTitleTemplate: '{language} Groups & Communities ({year}) | {site_name}',
    languageDescriptionTemplate:
      'Discover and join active {language} speaking groups across WhatsApp, Telegram, Discord, Signal, Facebook, and Reddit.',

    exploreTitleTemplate: 'Active {category} {platform_label} Links ({year}) | {site_name}',
    exploreDescriptionTemplate:
      'Join {count}+ verified {category} {platform_label} links. Updated daily with real-time member counts on {site_name}.',

    blogTitleTemplate: '{post_title} | {site_name} Blog',
    blogDescriptionTemplate: '{post_excerpt}',

    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  };
}

export function getDefaultTrackedKeywords(): TrackedSeoKeyword[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'kw_whatsapp_groups',
      keyword: 'whatsapp group links',
      targetUrl: '/whatsapp-groups',
      gscPosition: null,
      previousPosition: null,
      gscClicks: 0,
      gscImpressions: 0,
      notes: 'Primary WhatsApp hub keyword',
      updatedAt: now,
    },
    {
      id: 'kw_telegram_channels',
      keyword: 'telegram channels directory',
      targetUrl: '/telegram-channels',
      gscPosition: null,
      previousPosition: null,
      gscClicks: 0,
      gscImpressions: 0,
      notes: 'Primary Telegram hub keyword',
      updatedAt: now,
    },
    {
      id: 'kw_discord_servers',
      keyword: 'active discord servers list',
      targetUrl: '/discord-servers',
      gscPosition: null,
      previousPosition: null,
      gscClicks: 0,
      gscImpressions: 0,
      notes: 'Primary Discord hub keyword',
      updatedAt: now,
    },
    {
      id: 'kw_free_fire_wa',
      keyword: 'free fire whatsapp group links',
      targetUrl: '/blog',
      gscPosition: null,
      previousPosition: null,
      gscClicks: 0,
      gscImpressions: 0,
      notes: 'High-intent gaming blog & group keyword',
      updatedAt: now,
    },
  ];
}

const DATA_DIR = path.join(process.cwd(), '.data');
const SEO_SETTINGS_FILE = path.join(DATA_DIR, 'seo-settings.json');
const SEO_KEYWORDS_FILE = path.join(DATA_DIR, 'seo-rankings.json');

const globalForSeo = globalThis as unknown as {
  __grouplinksSeoSettings?: SeoSettings;
  __grouplinksTrackedKeywords?: TrackedSeoKeyword[];
};

function isNodeRuntime(): boolean {
  return (
    typeof window === 'undefined' &&
    typeof process !== 'undefined' &&
    typeof process.cwd === 'function' &&
    Boolean(process.versions?.node)
  );
}

function ensureDataDir(): void {
  if (!isNodeRuntime()) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('[seo-settings] Could not create .data dir:', err);
  }
}

function sanitizeString(val: unknown, fallback: string, maxLen = 300): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function sanitizeOptionalString(val: unknown, fallback: string, maxLen = 200): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function mergeSeoSettings(raw: Partial<SeoSettings> | null | undefined): SeoSettings {
  const defaults = getDefaultSeoSettings();
  if (!raw || typeof raw !== 'object') return defaults;

  const keywords = Array.isArray(raw.defaultKeywords)
    ? raw.defaultKeywords
        .map((k) => (typeof k === 'string' ? k.trim() : ''))
        .filter(Boolean)
        .slice(0, 40)
    : defaults.defaultKeywords;

  return {
    siteName: sanitizeString(raw.siteName, defaults.siteName, 80),
    titleSeparator: sanitizeString(raw.titleSeparator, defaults.titleSeparator, 5),
    defaultOgImage: sanitizeString(raw.defaultOgImage, defaults.defaultOgImage, 300),
    defaultKeywords: keywords.length > 0 ? keywords : defaults.defaultKeywords,
    robotsIndexSite: typeof raw.robotsIndexSite === 'boolean' ? raw.robotsIndexSite : defaults.robotsIndexSite,
    exploreMinIndexCount:
      typeof raw.exploreMinIndexCount === 'number' && Number.isFinite(raw.exploreMinIndexCount)
        ? Math.max(0, Math.min(100, Math.floor(raw.exploreMinIndexCount)))
        : defaults.exploreMinIndexCount,
    googleSiteVerification: sanitizeOptionalString(raw.googleSiteVerification, defaults.googleSiteVerification, 160),
    bingSiteVerification: sanitizeOptionalString(raw.bingSiteVerification, defaults.bingSiteVerification, 160),
    twitterHandle: sanitizeOptionalString(raw.twitterHandle, defaults.twitterHandle, 60),

    homeTitle: sanitizeString(raw.homeTitle, defaults.homeTitle, 200),
    homeDescription: sanitizeString(raw.homeDescription, defaults.homeDescription, 320),

    groupTitleTemplate: sanitizeString(raw.groupTitleTemplate, defaults.groupTitleTemplate, 220),
    groupDescriptionTemplate: sanitizeString(raw.groupDescriptionTemplate, defaults.groupDescriptionTemplate, 320),

    tagTitleTemplate: sanitizeString(raw.tagTitleTemplate, defaults.tagTitleTemplate, 220),
    tagDescriptionTemplate: sanitizeString(raw.tagDescriptionTemplate, defaults.tagDescriptionTemplate, 320),

    categoryTitleTemplate: sanitizeString(raw.categoryTitleTemplate, defaults.categoryTitleTemplate, 220),
    categoryDescriptionTemplate: sanitizeString(raw.categoryDescriptionTemplate, defaults.categoryDescriptionTemplate, 320),

    platformTitleTemplate: sanitizeString(raw.platformTitleTemplate, defaults.platformTitleTemplate, 220),
    platformDescriptionTemplate: sanitizeString(raw.platformDescriptionTemplate, defaults.platformDescriptionTemplate, 320),

    countryTitleTemplate: sanitizeString(raw.countryTitleTemplate, defaults.countryTitleTemplate, 220),
    countryDescriptionTemplate: sanitizeString(raw.countryDescriptionTemplate, defaults.countryDescriptionTemplate, 320),

    languageTitleTemplate: sanitizeString(raw.languageTitleTemplate, defaults.languageTitleTemplate, 220),
    languageDescriptionTemplate: sanitizeString(raw.languageDescriptionTemplate, defaults.languageDescriptionTemplate, 320),

    exploreTitleTemplate: sanitizeString(raw.exploreTitleTemplate, defaults.exploreTitleTemplate, 220),
    exploreDescriptionTemplate: sanitizeString(raw.exploreDescriptionTemplate, defaults.exploreDescriptionTemplate, 320),

    blogTitleTemplate: sanitizeString(raw.blogTitleTemplate, defaults.blogTitleTemplate, 220),
    blogDescriptionTemplate: sanitizeString(raw.blogDescriptionTemplate, defaults.blogDescriptionTemplate, 320),

    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'system',
  };
}

export function getSeoSettings(): SeoSettings {
  if (globalForSeo.__grouplinksSeoSettings) {
    return globalForSeo.__grouplinksSeoSettings;
  }

  if (!isNodeRuntime()) {
    return getDefaultSeoSettings();
  }

  try {
    ensureDataDir();
    if (fs.existsSync(SEO_SETTINGS_FILE)) {
      const raw = fs.readFileSync(SEO_SETTINGS_FILE, 'utf-8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw);
        const merged = mergeSeoSettings(parsed);
        globalForSeo.__grouplinksSeoSettings = merged;
        return merged;
      }
    }

    // Seed from existing ContentSettings if customized previously
    const contentSettings = getContentSettings();
    const defaults = getDefaultSeoSettings();
    const seeded: SeoSettings = {
      ...defaults,
      siteName: contentSettings.siteTitle || defaults.siteName,
      groupTitleTemplate:
        contentSettings.detailTitleTemplate &&
        contentSettings.detailTitleTemplate !== '(Group Title) - Group Links'
          ? contentSettings.detailTitleTemplate
          : defaults.groupTitleTemplate,
      groupDescriptionTemplate:
        contentSettings.detailDescriptionTemplate || defaults.groupDescriptionTemplate,
    };

    fs.writeFileSync(SEO_SETTINGS_FILE, JSON.stringify(seeded, null, 2), 'utf-8');
    globalForSeo.__grouplinksSeoSettings = seeded;
    return seeded;
  } catch (err) {
    console.warn('[seo-settings] Failed reading seo-settings.json:', err);
    const defaults = getDefaultSeoSettings();
    globalForSeo.__grouplinksSeoSettings = defaults;
    return defaults;
  }
}

export function updateSeoSettings(partial: Partial<SeoSettings>, updatedBy = 'admin'): SeoSettings {
  const current = getSeoSettings();
  const merged = mergeSeoSettings({
    ...current,
    ...partial,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });

  globalForSeo.__grouplinksSeoSettings = merged;

  if (isNodeRuntime()) {
    try {
      ensureDataDir();
      fs.writeFileSync(SEO_SETTINGS_FILE, JSON.stringify(merged, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[seo-settings] Failed writing seo-settings.json:', err);
    }
  }

  // Keep legacy ContentSettings fields in sync
  try {
    updateContentSettings({
      siteTitle: merged.siteName,
      detailTitleTemplate: merged.groupTitleTemplate,
      detailDescriptionTemplate: merged.groupDescriptionTemplate,
      updatedBy,
    });
  } catch (err) {
    console.warn('[seo-settings] ContentSettings sync notice:', err);
  }

  return merged;
}

export function resetSeoSettings(updatedBy = 'admin'): SeoSettings {
  const defaults = {
    ...getDefaultSeoSettings(),
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  return updateSeoSettings(defaults, updatedBy);
}

export function getTrackedKeywords(): TrackedSeoKeyword[] {
  if (globalForSeo.__grouplinksTrackedKeywords) {
    return globalForSeo.__grouplinksTrackedKeywords;
  }

  if (!isNodeRuntime()) {
    return getDefaultTrackedKeywords();
  }

  try {
    ensureDataDir();
    if (fs.existsSync(SEO_KEYWORDS_FILE)) {
      const raw = fs.readFileSync(SEO_KEYWORDS_FILE, 'utf-8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          globalForSeo.__grouplinksTrackedKeywords = parsed;
          return parsed;
        }
      }
    }
    const defaults = getDefaultTrackedKeywords();
    fs.writeFileSync(SEO_KEYWORDS_FILE, JSON.stringify(defaults, null, 2), 'utf-8');
    globalForSeo.__grouplinksTrackedKeywords = defaults;
    return defaults;
  } catch (err) {
    console.warn('[seo-settings] Failed reading seo-rankings.json:', err);
    const defaults = getDefaultTrackedKeywords();
    globalForSeo.__grouplinksTrackedKeywords = defaults;
    return defaults;
  }
}

export function saveTrackedKeywords(keywords: TrackedSeoKeyword[]): TrackedSeoKeyword[] {
  globalForSeo.__grouplinksTrackedKeywords = keywords;
  if (isNodeRuntime()) {
    try {
      ensureDataDir();
      fs.writeFileSync(SEO_KEYWORDS_FILE, JSON.stringify(keywords, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[seo-settings] Failed saving seo-rankings.json:', err);
    }
  }
  return keywords;
}
