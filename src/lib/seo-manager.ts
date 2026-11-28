import { Group, Platform } from '@/src/types';
import { ContentSettings } from '@/src/lib/content-settings';
import { getSeoSettings, SeoSettings } from '@/src/lib/seo-settings';
import { PLATFORM_DISPLAY_NAMES } from '@/src/lib/taxonomy';

function getPlatformPrettyLabel(platform: Platform | string): string {
  const key = String(platform || '').toLowerCase() as Platform;
  return PLATFORM_DISPLAY_NAMES[key] || `${String(platform || 'Community').toUpperCase()} Groups`;
}

function cleanWhitespace(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\|\s*\|/g, '|')
    .replace(/—\s*\|/g, '|')
    .replace(/-\s*\|/g, '|')
    .replace(/^\s*[\|\-—]\s*/, '')
    .replace(/\s*[\|\-—]\s*$/, '')
    .trim();
}

export function applySeoTemplate(
  template: string,
  tokens: Record<string, string | number | undefined | null>
): string {
  const year = String(new Date().getFullYear());
  const merged: Record<string, string> = {
    year,
  };

  for (const [key, value] of Object.entries(tokens)) {
    merged[key] = value !== undefined && value !== null ? String(value).trim() : '';
  }

  let output = template || '';

  // Modern {token} syntax (case-insensitive)
  output = output.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, rawKey: string) => {
    const k = rawKey.toLowerCase();
    return merged[k] ?? '';
  });

  // Legacy (Token Name) syntax for backward compatibility
  const legacyMap: Record<string, string> = {
    '(Group Title)': merged.group_title || '',
    '(Group Category)': merged.category || '',
    '(Group Tags)': merged.tags || '',
    '(Site Title)': merged.site_name || '',
    '(Group Platform)': merged.platform || '',
    '(Group Description)': merged.group_description || '',
  };

  for (const [legacyToken, val] of Object.entries(legacyMap)) {
    if (output.includes(legacyToken)) {
      output = output.split(legacyToken).join(val);
    }
  }

  return cleanWhitespace(output);
}

export function clampDescription(desc: string, max = 160): string {
  const cleaned = cleanWhitespace(desc);
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 3).trim()}...`;
}

export const SEOManager = {
  resolveHome: (overrideSettings?: SeoSettings) => {
    const settings = overrideSettings || getSeoSettings();
    const tokens = {
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };
    return {
      title: applySeoTemplate(settings.homeTitle, tokens),
      description: clampDescription(applySeoTemplate(settings.homeDescription, tokens), 160),
    };
  },

  resolveDetail: (
    group: Group,
    legacyOrSeoSettings?: ContentSettings | SeoSettings,
    titleOverride?: string
  ) => {
    const seoSettings =
      legacyOrSeoSettings && 'groupTitleTemplate' in legacyOrSeoSettings
        ? legacyOrSeoSettings
        : getSeoSettings();

    const platformUpper = (group.platform || 'community').toUpperCase();
    const platformLabel = getPlatformPrettyLabel(group.platform);
    const displayTitle = titleOverride || group.title;
    const fallbackDesc = `Join ${displayTitle} on ${platformLabel}. Connect with active members in ${group.category || 'General'} and explore verified invite links on ${seoSettings.siteName}.`;
    const rawDescription = (group.metaDescription || group.description || fallbackDesc).trim();

    const tokens = {
      group_title: displayTitle,
      title: displayTitle,
      category: group.category || 'General',
      tags: (group.customTags || []).slice(0, 5).join(', '),
      platform: platformUpper,
      platform_label: platformLabel,
      country: group.region || 'Global',
      language: group.language || 'English',
      members: group.memberCount ? group.memberCount.toLocaleString() : 'Active',
      site_name: seoSettings.siteName,
      sep: seoSettings.titleSeparator,
      group_description: rawDescription,
      description: rawDescription,
    };

    const resolvedTitle = applySeoTemplate(seoSettings.groupTitleTemplate, tokens);
    const resolvedDesc = applySeoTemplate(seoSettings.groupDescriptionTemplate, tokens);

    return {
      title: resolvedTitle || `${displayTitle} | ${seoSettings.siteName}`,
      description: clampDescription(resolvedDesc || fallbackDesc, 160),
    };
  },

  resolveTag: (tagName: string, overrideSettings?: SeoSettings) => {
    const settings = overrideSettings || getSeoSettings();
    const cleanTag = tagName.replace(/^#+/, '').trim();
    const displayTag = `#${cleanTag}`;
    const tokens = {
      tag: displayTag,
      tag_plain: cleanTag,
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    return {
      title: applySeoTemplate(settings.tagTitleTemplate, tokens),
      description: clampDescription(applySeoTemplate(settings.tagDescriptionTemplate, tokens), 160),
    };
  },

  resolveCategory: (categoryName: string, overrideSettings?: SeoSettings) => {
    const settings = overrideSettings || getSeoSettings();
    const tokens = {
      category: categoryName,
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    return {
      title: applySeoTemplate(settings.categoryTitleTemplate, tokens),
      description: clampDescription(applySeoTemplate(settings.categoryDescriptionTemplate, tokens), 160),
    };
  },

  resolvePlatform: (platform: Platform, overrideSettings?: SeoSettings) => {
    const settings = overrideSettings || getSeoSettings();
    const platformLabel = getPlatformPrettyLabel(platform);
    const tokens = {
      platform: platform.toUpperCase(),
      platform_label: platformLabel,
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    return {
      title: applySeoTemplate(settings.platformTitleTemplate, tokens),
      description: clampDescription(applySeoTemplate(settings.platformDescriptionTemplate, tokens), 160),
    };
  },

  resolveCountry: (country: string, overrideSettings?: SeoSettings) => {
    const settings = overrideSettings || getSeoSettings();
    const tokens = {
      country,
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    return {
      title: applySeoTemplate(settings.countryTitleTemplate, tokens),
      description: clampDescription(applySeoTemplate(settings.countryDescriptionTemplate, tokens), 160),
    };
  },

  resolveLanguage: (language: string, overrideSettings?: SeoSettings) => {
    const settings = overrideSettings || getSeoSettings();
    const tokens = {
      language,
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    return {
      title: applySeoTemplate(settings.languageTitleTemplate, tokens),
      description: clampDescription(applySeoTemplate(settings.languageDescriptionTemplate, tokens), 160),
    };
  },

  resolveExplore: (
    platform: Platform,
    categoryName: string,
    activeCount: number,
    overrideSettings?: SeoSettings
  ) => {
    const settings = overrideSettings || getSeoSettings();
    const platformLabel = getPlatformPrettyLabel(platform);
    const tokens = {
      platform: platform.toUpperCase(),
      platform_label: platformLabel,
      category: categoryName,
      count: activeCount > 0 ? String(activeCount) : 'Active',
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    return {
      title: applySeoTemplate(settings.exploreTitleTemplate, tokens),
      description: clampDescription(applySeoTemplate(settings.exploreDescriptionTemplate, tokens), 160),
    };
  },

  resolveBlogPost: (
    params: {
      title: string;
      seoTitle?: string | null;
      seoDescription?: string | null;
      excerpt?: string | null;
      category?: string | null;
      authorName?: string | null;
    },
    overrideSettings?: SeoSettings
  ) => {
    const settings = overrideSettings || getSeoSettings();
    const baseTitle = (params.seoTitle || params.title || '').trim();
    const baseExcerpt = (params.seoDescription || params.excerpt || '').trim();
    const tokens = {
      post_title: baseTitle,
      post_excerpt: baseExcerpt,
      category: params.category || 'Guides',
      author: params.authorName || `${settings.siteName} Editorial`,
      site_name: settings.siteName,
      sep: settings.titleSeparator,
    };

    // If post has an explicit custom SEO title, respect it directly; otherwise apply template
    const resolvedTitle = params.seoTitle?.trim()
      ? params.seoTitle.trim()
      : applySeoTemplate(settings.blogTitleTemplate, tokens);

    const resolvedDescription = params.seoDescription?.trim()
      ? params.seoDescription.trim()
      : applySeoTemplate(settings.blogDescriptionTemplate, tokens);

    return {
      title: resolvedTitle || `${baseTitle} | ${settings.siteName}`,
      description: clampDescription(resolvedDescription || baseExcerpt, 160),
    };
  },
};
