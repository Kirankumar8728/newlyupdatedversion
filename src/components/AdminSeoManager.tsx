'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Globe,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Save,
  RotateCcw,
  RefreshCw,
  Plus,
  Trash2,
  ExternalLink,
  Sparkles,
  FileText,
  Tag,
  Layers,
  MapPin,
  Languages,
  Compass,
  BookOpen,
  Home,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  Sliders,
  BarChart3,
  ShieldCheck,
} from 'lucide-react';
import { getAdminAuthHeaders } from '@/src/utils/adminAuth';
import type { SeoSettings } from '@/src/lib/seo-settings';

interface TechnicalCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

interface KeywordAuditResult {
  id: string;
  keyword: string;
  targetUrl: string;
  gscPosition: number | null;
  previousPosition: number | null;
  gscClicks: number;
  gscImpressions: number;
  notes: string;
  updatedAt: string;
  readinessScore: number;
  matchingGroupsCount: number;
  matchingPostsCount: number;
  resolvedTargetTitle: string;
  resolvedTargetDescription: string;
  titleMatchesKeyword: boolean;
  descriptionMatchesKeyword: boolean;
  recommendations: string[];
  googleSearchUrl: string;
  googleSiteQueryUrl: string;
}

interface TopGroupAudit {
  id: string;
  title: string;
  resolvedTitle: string;
  titleLength: number;
  platform: string;
  category: string;
  path: string;
  clicks: number;
  upvotes: number;
  memberCount: number;
  tagsCount: number;
}

interface SeoRankingsReport {
  generatedAt: string;
  siteUrl: string;
  domain: string;
  overallSeoScore: number;
  technicalChecks: TechnicalCheck[];
  inventory: {
    estimatedIndexableUrls: number;
    totalActiveGroups: number;
    expiredGroups: number;
    optimalTitleCount: number;
    optimalTitlePct: number;
    shortTitleCount: number;
    longTitleCount: number;
    optimalDescCount: number;
    optimalDescPct: number;
    missingDescCount: number;
    withTagsPct: number;
    withImagePct: number;
    publishedBlogPosts: number;
    totalBlogPosts: number;
    avgBlogSeoScore: number;
    avgBlogWordCount: number;
    postsMissingFocusKw: number;
    postsMissingMetaDesc: number;
    platformHubsCount: number;
    categoriesCount: number;
    tagsCount: number;
    countriesCount: number;
    languagesCount: number;
    indexedExploreHubs: number;
    noIndexExploreHubs: number;
    exploreThreshold: number;
  };
  topTags: Array<{ name: string; slug: string; count: number }>;
  topPerformingGroups: TopGroupAudit[];
  keywordAudits: KeywordAuditResult[];
}

type TemplateKeyConfig = {
  id: string;
  label: string;
  routeHint: string;
  titleField: keyof SeoSettings;
  descField: keyof SeoSettings;
  tokens: string[];
  sampleUrl: string;
  sampleTokens: Record<string, string>;
  icon: React.ReactNode;
};

function previewTemplate(template: string, tokens: Record<string, string>): string {
  const year = String(new Date().getFullYear());
  const map: Record<string, string> = { year, ...tokens };
  let out = (template || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k: string) => map[k.toLowerCase()] ?? '');
  const legacy: Record<string, string> = {
    '(Group Title)': map.group_title || '',
    '(Group Category)': map.category || '',
    '(Group Tags)': map.tags || '',
    '(Site Title)': map.site_name || '',
    '(Group Platform)': map.platform || '',
    '(Group Description)': map.group_description || '',
  };
  for (const [k, v] of Object.entries(legacy)) {
    if (out.includes(k)) out = out.split(k).join(v);
  }
  return out
    .replace(/\s+/g, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\|\s*\|/g, '|')
    .trim();
}

function getLengthBadge(len: number, min: number, max: number) {
  if (len >= min && len <= max) {
    return {
      text: `${len} chars (Optimal)`,
      cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    };
  }
  if (len < min) {
    return {
      text: `${len} chars (Short · aim ${min}-${max})`,
      cls: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    };
  }
  return {
    text: `${len} chars (Long · may truncate >${max})`,
    cls: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
  };
}

export const AdminSeoManager: React.FC = () => {
  const [subTab, setSubTab] = useState<'templates' | 'global' | 'rankings'>('templates');
  const [settings, setSettings] = useState<SeoSettings | null>(null);
  const [keywordsText, setKeywordsText] = useState('');
  const [report, setReport] = useState<SeoRankingsReport | null>(null);

  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add keyword tracker form
  const [newKeyword, setNewKeyword] = useState('');
  const [newTargetUrl, setNewTargetUrl] = useState('/whatsapp-groups');
  const [newPosition, setNewPosition] = useState('');
  const [newClicks, setNewClicks] = useState('');
  const [newImpressions, setNewImpressions] = useState('');
  const [isMutatingKeyword, setIsMutatingKeyword] = useState(false);

  // Inline edit state for a tracked keyword's GSC metrics
  const [editingKwId, setEditingKwId] = useState<string | null>(null);
  const [editPos, setEditPos] = useState('');
  const [editClicks, setEditClicks] = useState('');
  const [editImpressions, setEditImpressions] = useState('');

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  const fetchSettings = useCallback(async () => {
    setIsLoadingSettings(true);
    try {
      const res = await fetch('/api/admin/seo-settings', {
        headers: { ...getAdminAuthHeaders() },
      });
      const data = await res.json();
      if (data.success && data.settings) {
        setSettings(data.settings);
        setKeywordsText((data.settings.defaultKeywords || []).join(', '));
      } else {
        showNotice('error', data.error || 'Failed to load SEO settings.');
      }
    } catch {
      showNotice('error', 'Network error while loading SEO settings.');
    } finally {
      setIsLoadingSettings(false);
    }
  }, []);

  const fetchRankingsReport = useCallback(async () => {
    setIsLoadingReport(true);
    try {
      const res = await fetch('/api/admin/seo-rankings', {
        headers: { ...getAdminAuthHeaders() },
      });
      const data = await res.json();
      if (data.success) {
        setReport(data);
      } else {
        showNotice('error', data.error || 'Failed to load SEO rankings report.');
      }
    } catch {
      showNotice('error', 'Network error while running SEO rankings audit.');
    } finally {
      setIsLoadingReport(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
    fetchRankingsReport();
  }, [fetchSettings, fetchRankingsReport]);

  const handleSaveSettings = async () => {
    if (!settings) return;
    setIsSaving(true);
    try {
      const parsedKeywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const payload: SeoSettings = {
        ...settings,
        defaultKeywords: parsedKeywords,
      };

      const res = await fetch('/api/admin/seo-settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success && data.settings) {
        setSettings(data.settings);
        setKeywordsText((data.settings.defaultKeywords || []).join(', '));
        showNotice('success', data.message || 'SEO settings & templates saved!');
        fetchRankingsReport();
      } else {
        showNotice('error', data.error || 'Failed to save SEO settings.');
      }
    } catch {
      showNotice('error', 'Network error while saving SEO settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setIsSaving(true);
    try {
      const res = await fetch('/api/admin/seo-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({ reset: true }),
      });
      const data = await res.json();
      if (data.success && data.settings) {
        setSettings(data.settings);
        setKeywordsText((data.settings.defaultKeywords || []).join(', '));
        showNotice('success', data.message || 'Reset SEO templates to recommended defaults.');
        fetchRankingsReport();
      } else {
        showNotice('error', data.error || 'Failed to reset SEO settings.');
      }
    } catch {
      showNotice('error', 'Network error while resetting SEO settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleInsertToken = (field: keyof SeoSettings, token: string) => {
    if (!settings) return;
    const current = String(settings[field] || '');
    const spacer = current && !current.endsWith(' ') ? ' ' : '';
    setSettings({
      ...settings,
      [field]: `${current}${spacer}${token}`,
    });
  };

  const handleAddKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyword.trim()) return;
    setIsMutatingKeyword(true);
    try {
      const res = await fetch('/api/admin/seo-rankings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({
          action: 'add',
          keyword: newKeyword.trim(),
          targetUrl: newTargetUrl.trim() || '/',
          gscPosition: newPosition ? Number(newPosition) : null,
          gscClicks: newClicks ? Number(newClicks) : 0,
          gscImpressions: newImpressions ? Number(newImpressions) : 0,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNewKeyword('');
        setNewPosition('');
        setNewClicks('');
        setNewImpressions('');
        showNotice('success', data.message || 'Keyword added to tracker.');
        await fetchRankingsReport();
      } else {
        showNotice('error', data.error || 'Could not add keyword.');
      }
    } catch {
      showNotice('error', 'Network error while adding keyword.');
    } finally {
      setIsMutatingKeyword(false);
    }
  };

  const handleSaveKeywordMetrics = async (id: string) => {
    setIsMutatingKeyword(true);
    try {
      const res = await fetch('/api/admin/seo-rankings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({
          action: 'update',
          id,
          gscPosition: editPos === '' ? null : Number(editPos),
          gscClicks: Number(editClicks || 0),
          gscImpressions: Number(editImpressions || 0),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setEditingKwId(null);
        showNotice('success', data.message || 'Updated ranking metrics.');
        await fetchRankingsReport();
      } else {
        showNotice('error', data.error || 'Could not update keyword.');
      }
    } catch {
      showNotice('error', 'Network error while updating keyword.');
    } finally {
      setIsMutatingKeyword(false);
    }
  };

  const handleDeleteKeyword = async (id: string) => {
    setIsMutatingKeyword(true);
    try {
      const res = await fetch('/api/admin/seo-rankings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (data.success) {
        showNotice('success', 'Removed tracked keyword.');
        await fetchRankingsReport();
      }
    } catch {
      showNotice('error', 'Failed to delete keyword.');
    } finally {
      setIsMutatingKeyword(false);
    }
  };

  if (isLoadingSettings || !settings) {
    return (
      <div className="flex-1 min-h-0 w-full flex items-center justify-center p-12 text-neutral-500 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
        <span>Loading SEO Settings &amp; Rankings Studio...</span>
      </div>
    );
  }

  const templateConfigs: TemplateKeyConfig[] = [
    {
      id: 'groups',
      label: 'Group Detail Pages',
      routeHint: '/group/[slug], /community/[slug], /server/[slug], /bot/[slug]',
      titleField: 'groupTitleTemplate',
      descField: 'groupDescriptionTemplate',
      tokens: ['{group_title}', '{platform}', '{platform_label}', '{category}', '{tags}', '{country}', '{language}', '{members}', '{year}', '{site_name}', '{group_description}'],
      sampleUrl: 'https://grouplinks.app/group/free-fire-tournaments-india',
      sampleTokens: {
        group_title: 'Free Fire Pro Tournaments India',
        platform: 'WHATSAPP',
        platform_label: 'WhatsApp Groups',
        category: 'Gaming',
        tags: 'freefire, gaming, tournaments',
        country: 'India',
        language: 'English',
        members: '842',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
        group_description:
          'Join active Free Fire custom rooms, daily squad scrims, and verified tournament updates with 842 players.',
      },
      icon: <Layers className="w-4 h-4 text-indigo-500" />,
    },
    {
      id: 'tags',
      label: 'Tag Pages',
      routeHint: '/tag/[slug]',
      titleField: 'tagTitleTemplate',
      descField: 'tagDescriptionTemplate',
      tokens: ['{tag}', '{tag_plain}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/tag/free-fire',
      sampleTokens: {
        tag: '#FreeFire',
        tag_plain: 'FreeFire',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <Tag className="w-4 h-4 text-emerald-500" />,
    },
    {
      id: 'categories',
      label: 'Category Pages',
      routeHint: '/categories/[slug]',
      titleField: 'categoryTitleTemplate',
      descField: 'categoryDescriptionTemplate',
      tokens: ['{category}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/categories/gaming',
      sampleTokens: {
        category: 'Gaming',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <Sparkles className="w-4 h-4 text-amber-500" />,
    },
    {
      id: 'platforms',
      label: 'Platform Hub Pages',
      routeHint: '/whatsapp-groups, /telegram-channels, /discord-servers, etc.',
      titleField: 'platformTitleTemplate',
      descField: 'platformDescriptionTemplate',
      tokens: ['{platform}', '{platform_label}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/whatsapp-groups',
      sampleTokens: {
        platform: 'WHATSAPP',
        platform_label: 'WhatsApp Groups',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <Globe className="w-4 h-4 text-sky-500" />,
    },
    {
      id: 'explore',
      label: 'Explore Combination Hubs',
      routeHint: '/explore/[platform]-[category]',
      titleField: 'exploreTitleTemplate',
      descField: 'exploreDescriptionTemplate',
      tokens: ['{category}', '{platform}', '{platform_label}', '{count}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/explore/whatsapp-gaming',
      sampleTokens: {
        category: 'Gaming',
        platform: 'WHATSAPP',
        platform_label: 'WhatsApp Groups',
        count: '48',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <Compass className="w-4 h-4 text-violet-500" />,
    },
    {
      id: 'countries',
      label: 'Country / Region Pages',
      routeHint: '/country/[slug]',
      titleField: 'countryTitleTemplate',
      descField: 'countryDescriptionTemplate',
      tokens: ['{country}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/country/india',
      sampleTokens: {
        country: 'India',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <MapPin className="w-4 h-4 text-rose-500" />,
    },
    {
      id: 'languages',
      label: 'Language Pages',
      routeHint: '/language/[slug]',
      titleField: 'languageTitleTemplate',
      descField: 'languageDescriptionTemplate',
      tokens: ['{language}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/language/hindi',
      sampleTokens: {
        language: 'Hindi',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <Languages className="w-4 h-4 text-teal-500" />,
    },
    {
      id: 'blog',
      label: 'Blog Articles',
      routeHint: '/blog/[slug] (applies when post has no custom SEO title)',
      titleField: 'blogTitleTemplate',
      descField: 'blogDescriptionTemplate',
      tokens: ['{post_title}', '{post_excerpt}', '{category}', '{author}', '{year}', '{site_name}'],
      sampleUrl: 'https://grouplinks.app/blog/ultimate-free-fire-whatsapp-group-links',
      sampleTokens: {
        post_title: 'Ultimate Free Fire WhatsApp Group Links',
        post_excerpt:
          'Join active Free Fire WhatsApp group links to find pro teammates, custom room tournaments, and verified updates.',
        category: 'Gaming Guides',
        author: 'Group Links Editorial',
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <BookOpen className="w-4 h-4 text-indigo-400" />,
    },
    {
      id: 'home',
      label: 'Homepage',
      routeHint: '/',
      titleField: 'homeTitle',
      descField: 'homeDescription',
      tokens: ['{site_name}', '{year}'],
      sampleUrl: 'https://grouplinks.app',
      sampleTokens: {
        site_name: settings.siteName,
        sep: settings.titleSeparator,
      },
      icon: <Home className="w-4 h-4 text-blue-500" />,
    },
  ];

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-contain p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header + Action Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
          <div>
            <h2 className="text-xl font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
              <Search className="w-5 h-5 text-emerald-500" />
              <span>SEO Templates, Settings &amp; Rankings Center</span>
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Customize live title &amp; meta templates for groups, tags, categories, platforms, countries, languages, and blog posts, and audit your real SEO health &amp; keyword rankings.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {subTab !== 'rankings' ? (
              <>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  disabled={isSaving}
                  className="px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save SEO Changes</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={fetchRankingsReport}
                disabled={isLoadingReport}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingReport ? 'animate-spin' : ''}`} />
                <span>Refresh Live Audit</span>
              </button>
            )}
          </div>
        </div>

        {/* Notice Banner */}
        {notice && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Sub-navigation */}
        <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('templates')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'templates'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Title &amp; Meta Templates (9 Page Types)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('global')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'global'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Global SEO &amp; Indexing Options</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('rankings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              subTab === 'rankings'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>SEO Rankings &amp; Live Audit</span>
            {report && (
              <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-500 text-[10px] font-mono">
                {report.overallSeoScore}/100
              </span>
            )}
          </button>
        </div>

        {/* SUB-TAB 1: TITLE & META TEMPLATES */}
        {subTab === 'templates' && (
          <div className="space-y-5">
            <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 text-xs text-indigo-800 dark:text-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <strong>How templates work:</strong> Click any variable chip below a field to insert it (e.g.{' '}
                <code className="px-1 py-0.5 rounded bg-indigo-500/15 font-mono">{'{group_title}'}</code>,{' '}
                <code className="px-1 py-0.5 rounded bg-indigo-500/15 font-mono">{'{tag}'}</code>,{' '}
                <code className="px-1 py-0.5 rounded bg-indigo-500/15 font-mono">{'{year}'}</code>). Changes apply immediately to server-rendered HTML{' '}
                <code className="font-mono">&lt;title&gt;</code>, OpenGraph, and Twitter tags.
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5">
              {templateConfigs.map((cfg) => {
                const titleVal = String(settings[cfg.titleField] || '');
                const descVal = String(settings[cfg.descField] || '');
                const renderedTitle = previewTemplate(titleVal, cfg.sampleTokens);
                const renderedDesc = previewTemplate(descVal, cfg.sampleTokens);
                const titleBadge = getLengthBadge(renderedTitle.length, 30, 65);
                const descBadge = getLengthBadge(renderedDesc.length, 110, 160);

                return (
                  <div
                    key={cfg.id}
                    className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 dark:border-neutral-800 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                          {cfg.icon}
                        </div>
                        <div>
                          <h3 className="font-extrabold text-sm text-neutral-900 dark:text-white">{cfg.label}</h3>
                          <p className="text-[11px] font-mono text-neutral-400">{cfg.routeHint}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${titleBadge.cls}`}>
                          Title: {titleBadge.text}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${descBadge.cls}`}>
                          Meta: {descBadge.text}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Left: Template Inputs */}
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                            SEO Title Template
                          </label>
                          <input
                            type="text"
                            value={titleVal}
                            onChange={(e) =>
                              setSettings({
                                ...settings,
                                [cfg.titleField]: e.target.value,
                              })
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/70 text-xs font-mono text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                          />
                          <div className="flex items-center gap-1 flex-wrap pt-0.5">
                            <span className="text-[10px] text-neutral-400 mr-1">Insert:</span>
                            {cfg.tokens
                              .filter((t) => t !== '{group_description}' && t !== '{post_excerpt}')
                              .map((tok) => (
                                <button
                                  key={`${cfg.id}-t-${tok}`}
                                  type="button"
                                  onClick={() => handleInsertToken(cfg.titleField, tok)}
                                  className="px-1.5 py-0.5 rounded bg-neutral-100 hover:bg-indigo-100 dark:bg-neutral-800 dark:hover:bg-indigo-900/50 text-[10px] font-mono text-neutral-700 dark:text-neutral-300 transition-colors cursor-pointer"
                                >
                                  {tok}
                                </button>
                              ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                            Meta Description Template
                          </label>
                          <textarea
                            rows={2}
                            value={descVal}
                            onChange={(e) =>
                              setSettings({
                                ...settings,
                                [cfg.descField]: e.target.value,
                              })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/70 text-xs font-mono text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 resize-none"
                          />
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="text-[10px] text-neutral-400 mr-1">Insert:</span>
                            {cfg.tokens.map((tok) => (
                              <button
                                key={`${cfg.id}-d-${tok}`}
                                type="button"
                                onClick={() => handleInsertToken(cfg.descField, tok)}
                                className="px-1.5 py-0.5 rounded bg-neutral-100 hover:bg-emerald-100 dark:bg-neutral-800 dark:hover:bg-emerald-900/40 text-[10px] font-mono text-neutral-700 dark:text-neutral-300 transition-colors cursor-pointer"
                              >
                                {tok}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Right: Live Google SERP Preview */}
                      <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 flex flex-col justify-center space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-1">
                          Live Google Search Preview
                        </span>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate font-mono">
                          {cfg.sampleUrl}
                        </div>
                        <div className="text-base font-semibold text-blue-700 dark:text-blue-400 leading-snug line-clamp-2">
                          {renderedTitle || '(Empty Title)'}
                        </div>
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed line-clamp-3">
                          {renderedDesc.length > 160 ? `${renderedDesc.slice(0, 157)}...` : renderedDesc || '(Empty Description)'}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SUB-TAB 2: GLOBAL SEO & INDEXING */}
        {subTab === 'global' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-4">
              <h3 className="font-extrabold text-sm text-neutral-900 dark:text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-indigo-500" />
                <span>Brand, Social Cards &amp; Keywords</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                    Global Site Name ({'{site_name}'})
                  </label>
                  <input
                    type="text"
                    value={settings.siteName}
                    onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                    Title Separator
                  </label>
                  <select
                    value={settings.titleSeparator}
                    onChange={(e) => setSettings({ ...settings, titleSeparator: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-900 dark:text-white"
                  >
                    <option value="|">| (Pipe)</option>
                    <option value="-">- (Hyphen)</option>
                    <option value="—">— (Em Dash)</option>
                    <option value="·">· (Dot)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  Default OpenGraph / Social Share Image Path or URL
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    value={settings.defaultOgImage}
                    onChange={(e) => setSettings({ ...settings, defaultOgImage: e.target.value })}
                    placeholder="/og-image.png"
                    className="flex-1 px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono text-neutral-900 dark:text-white"
                  />
                  {settings.defaultOgImage && (
                    <img
                      src={settings.defaultOgImage}
                      alt="OG preview"
                      className="w-16 h-10 rounded-lg object-cover border border-neutral-200 dark:border-neutral-700 shrink-0 bg-neutral-900"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  Twitter / X Site Handle
                </label>
                <input
                  type="text"
                  value={settings.twitterHandle}
                  onChange={(e) => setSettings({ ...settings, twitterHandle: e.target.value })}
                  placeholder="@grouplinks"
                  className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono text-neutral-900 dark:text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  Default Global Keywords (comma-separated)
                </label>
                <textarea
                  rows={3}
                  value={keywordsText}
                  onChange={(e) => setKeywordsText(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-900 dark:text-white"
                />
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-4">
              <h3 className="font-extrabold text-sm text-neutral-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>Crawling, Indexing &amp; Search Console Verification</span>
              </h3>

              <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-neutral-900 dark:text-white block">
                    Allow Search Engine Indexing (Site-Wide)
                  </span>
                  <span className="text-[11px] text-neutral-500">
                    Keep ON for production so Google, Bing, and AI engines can index your pages.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings({ ...settings, robotsIndexSite: !settings.robotsIndexSite })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer shrink-0 ${
                    settings.robotsIndexSite
                      ? 'bg-emerald-600 text-white'
                      : 'bg-rose-600 text-white'
                  }`}
                >
                  {settings.robotsIndexSite ? 'INDEX ON' : 'NOINDEX'}
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  Minimum Groups Required to Index /explore/[platform]-[category] Pages
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={settings.exploreMinIndexCount}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      exploreMinIndexCount: Math.max(0, Math.min(100, Number(e.target.value || 0))),
                    })
                  }
                  className="w-32 px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono text-neutral-900 dark:text-white"
                />
                <p className="text-[11px] text-neutral-500">
                  Prevents thin-content penalties by keeping sparse combination pages noindex until they reach this threshold (recommended: 3–5).
                </p>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  Google Search Console Verification Token (HTML meta content)
                </label>
                <input
                  type="text"
                  value={settings.googleSiteVerification}
                  onChange={(e) => setSettings({ ...settings, googleSiteVerification: e.target.value })}
                  placeholder="e.g. abc123XYZ_verification_code"
                  className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono text-neutral-900 dark:text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300">
                  Bing Webmaster Verification Token (msvalidate.01)
                </label>
                <input
                  type="text"
                  value={settings.bingSiteVerification}
                  onChange={(e) => setSettings({ ...settings, bingSiteVerification: e.target.value })}
                  placeholder="Optional Bing verification string"
                  className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-mono text-neutral-900 dark:text-white"
                />
              </div>

              <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap gap-2">
                <a
                  href="/robots.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 inline-flex items-center gap-1"
                >
                  <span>View robots.txt</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href="/sitemap.xml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 inline-flex items-center gap-1"
                >
                  <span>View sitemap.xml</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href="/llms.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 inline-flex items-center gap-1"
                >
                  <span>View llms.txt</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: SEO RANKINGS & LIVE AUDIT */}
        {subTab === 'rankings' && (
          <div className="space-y-6">
            {isLoadingReport && !report ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs text-neutral-500">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
                <span>Auditing live database groups, blog articles, sitemaps, and tracked keywords...</span>
              </div>
            ) : report ? (
              <>
                {/* Top Summary KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs">
                    <span className="text-[11px] font-bold uppercase text-neutral-400 block">Site SEO Health Score</span>
                    <div className="flex items-baseline gap-1.5 mt-2">
                      <span
                        className={`text-3xl font-black font-mono ${
                          report.overallSeoScore >= 80
                            ? 'text-emerald-500'
                            : report.overallSeoScore >= 60
                            ? 'text-amber-500'
                            : 'text-rose-500'
                        }`}
                      >
                        {report.overallSeoScore}
                      </span>
                      <span className="text-xs font-bold text-neutral-400">/ 100</span>
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1.5">
                      {report.technicalChecks.filter((c) => c.status === 'pass').length}/{report.technicalChecks.length} checks passing
                    </p>
                  </div>

                  <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs">
                    <span className="text-[11px] font-bold uppercase text-neutral-400 block">Indexable Pages</span>
                    <div className="text-3xl font-black font-mono text-neutral-900 dark:text-white mt-2">
                      {report.inventory.estimatedIndexableUrls.toLocaleString()}
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1.5">
                      {report.inventory.totalActiveGroups} groups · {report.inventory.tagsCount} tags · {report.inventory.publishedBlogPosts} blogs
                    </p>
                  </div>

                  <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs">
                    <span className="text-[11px] font-bold uppercase text-neutral-400 block">Optimal Group Titles</span>
                    <div className="text-3xl font-black font-mono text-indigo-600 dark:text-indigo-400 mt-2">
                      {report.inventory.optimalTitlePct}%
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1.5">
                      {report.inventory.optimalTitleCount} optimal · {report.inventory.longTitleCount} long · {report.inventory.shortTitleCount} short
                    </p>
                  </div>

                  <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs">
                    <span className="text-[11px] font-bold uppercase text-neutral-400 block">Blog Avg SEO Score</span>
                    <div className="text-3xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-2">
                      {report.inventory.avgBlogSeoScore}/100
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1.5">
                      Avg {report.inventory.avgBlogWordCount.toLocaleString()} words across {report.inventory.publishedBlogPosts} posts
                    </p>
                  </div>
                </div>

                {/* Quick External Verification Tools */}
                <div className="p-4 rounded-2xl bg-gradient-to-r from-indigo-500/10 via-sky-500/5 to-emerald-500/10 border border-indigo-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-neutral-700 dark:text-neutral-200">
                    <strong>Verify live Google index &amp; search rankings for {report.domain}:</strong> Check indexed pages directly in Google or open Search Console to log exact positions below.
                  </div>
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <a
                      href={`https://www.google.com/search?q=${encodeURIComponent(`site:${report.domain}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-xs font-bold text-neutral-800 dark:text-neutral-100 hover:border-indigo-500 inline-flex items-center gap-1"
                    >
                      <span>Check site:{report.domain}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href="https://search.google.com/search-console"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <span>Google Search Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Keyword Ranking Readiness & Position Tracker */}
                <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="font-extrabold text-sm text-neutral-900 dark:text-white flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-emerald-500" />
                        <span>Keyword Rankings &amp; On-Page Readiness Tracker</span>
                      </h3>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        Track target keywords, inspect live on-page readiness from your active templates &amp; content, and log verified Google Search Console rank positions.
                      </p>
                    </div>
                  </div>

                  {/* Add Keyword Form */}
                  <form onSubmit={handleAddKeyword} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200/70 dark:border-neutral-800">
                    <input
                      type="text"
                      value={newKeyword}
                      onChange={(e) => setNewKeyword(e.target.value)}
                      placeholder="Target keyword (e.g. bgmi whatsapp group links)"
                      className="sm:col-span-4 px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs text-neutral-900 dark:text-white"
                      required
                    />
                    <input
                      type="text"
                      value={newTargetUrl}
                      onChange={(e) => setNewTargetUrl(e.target.value)}
                      placeholder="Target path (e.g. /whatsapp-groups)"
                      className="sm:col-span-3 px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono text-neutral-900 dark:text-white"
                    />
                    <input
                      type="number"
                      step="0.1"
                      min="1"
                      max="200"
                      value={newPosition}
                      onChange={(e) => setNewPosition(e.target.value)}
                      placeholder="GSC Rank #"
                      className="sm:col-span-1 px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono text-neutral-900 dark:text-white"
                    />
                    <input
                      type="number"
                      min="0"
                      value={newClicks}
                      onChange={(e) => setNewClicks(e.target.value)}
                      placeholder="Clicks"
                      className="sm:col-span-1 px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono text-neutral-900 dark:text-white"
                    />
                    <input
                      type="number"
                      min="0"
                      value={newImpressions}
                      onChange={(e) => setNewImpressions(e.target.value)}
                      placeholder="Impr."
                      className="sm:col-span-1 px-2.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono text-neutral-900 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={isMutatingKeyword}
                      className="sm:col-span-2 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Track Keyword</span>
                    </button>
                  </form>

                  {/* Tracked Keywords List */}
                  <div className="space-y-3">
                    {report.keywordAudits.map((kw) => {
                      const isEditing = editingKwId === kw.id;
                      const delta =
                        kw.gscPosition !== null && kw.previousPosition !== null
                          ? Number((kw.previousPosition - kw.gscPosition).toFixed(1))
                          : null;

                      return (
                        <div
                          key={kw.id}
                          className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-950/40 space-y-3"
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-sm text-neutral-900 dark:text-white">
                                  {kw.keyword}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-neutral-200/70 dark:bg-neutral-800 text-[10px] font-mono text-neutral-600 dark:text-neutral-300">
                                  {kw.targetUrl}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black font-mono ${
                                    kw.readinessScore >= 80
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                      : kw.readinessScore >= 55
                                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  SEO Readiness: {kw.readinessScore}/100
                                </span>
                              </div>
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center gap-3">
                                <span>Matching Groups: <strong className="text-neutral-800 dark:text-neutral-200">{kw.matchingGroupsCount}</strong></span>
                                <span>Matching Blogs: <strong className="text-neutral-800 dark:text-neutral-200">{kw.matchingPostsCount}</strong></span>
                                <span>Title Match: <strong className={kw.titleMatchesKeyword ? 'text-emerald-500' : 'text-amber-500'}>{kw.titleMatchesKeyword ? 'Yes' : 'Needs Improvement'}</strong></span>
                                <span>Meta Match: <strong className={kw.descriptionMatchesKeyword ? 'text-emerald-500' : 'text-amber-500'}>{kw.descriptionMatchesKeyword ? 'Yes' : 'Needs Improvement'}</strong></span>
                              </div>
                            </div>

                            {/* GSC Position & Actions */}
                            <div className="flex items-center gap-2 flex-wrap shrink-0">
                              {isEditing ? (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <input
                                    type="number"
                                    step="0.1"
                                    value={editPos}
                                    onChange={(e) => setEditPos(e.target.value)}
                                    placeholder="Rank #"
                                    className="w-20 px-2 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
                                  />
                                  <input
                                    type="number"
                                    value={editClicks}
                                    onChange={(e) => setEditClicks(e.target.value)}
                                    placeholder="Clicks"
                                    className="w-20 px-2 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
                                  />
                                  <input
                                    type="number"
                                    value={editImpressions}
                                    onChange={(e) => setEditImpressions(e.target.value)}
                                    placeholder="Impr."
                                    className="w-24 px-2 py-1 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveKeywordMetrics(kw.id)}
                                    disabled={isMutatingKeyword}
                                    className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingKwId(null)}
                                    className="px-2 py-1 rounded bg-neutral-200 dark:bg-neutral-800 text-xs font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <div className="px-3 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-xs flex items-center gap-2">
                                    <span className="text-neutral-400">Rank:</span>
                                    <strong className="font-mono text-neutral-900 dark:text-white">
                                      {kw.gscPosition !== null ? `#${kw.gscPosition}` : 'Not logged'}
                                    </strong>
                                    {delta !== null && delta !== 0 && (
                                      <span
                                        className={`inline-flex items-center text-[10px] font-bold ${
                                          delta > 0 ? 'text-emerald-500' : 'text-rose-500'
                                        }`}
                                      >
                                        {delta > 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                                        {Math.abs(delta)}
                                      </span>
                                    )}
                                    <span className="text-neutral-300 dark:text-neutral-700">|</span>
                                    <span className="text-[11px] text-neutral-500 font-mono">
                                      {kw.gscClicks} clicks · {kw.gscImpressions} impr
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingKwId(kw.id);
                                      setEditPos(kw.gscPosition !== null ? String(kw.gscPosition) : '');
                                      setEditClicks(String(kw.gscClicks || 0));
                                      setEditImpressions(String(kw.gscImpressions || 0));
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-neutral-200/70 hover:bg-neutral-300/70 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-[11px] font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                                  >
                                    Log Rank
                                  </button>

                                  <a
                                    href={kw.googleSearchUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <span>Google SERP</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>

                                  <a
                                    href={kw.googleSiteQueryUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <span>Indexed?</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteKeyword(kw.id)}
                                    disabled={isMutatingKeyword}
                                    className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                    title="Remove tracked keyword"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 bg-white dark:bg-neutral-900 rounded-lg p-2.5 border border-neutral-200/60 dark:border-neutral-800 space-y-1">
                            <div>
                              <span className="font-bold text-neutral-700 dark:text-neutral-300">Active Target Title:</span>{' '}
                              <span className="font-mono">{kw.resolvedTargetTitle}</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {kw.recommendations.map((rec, i) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-[10px] text-neutral-600 dark:text-neutral-300"
                                >
                                  • {rec}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Technical Checklist + Top Performing Group Pages */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Technical SEO Checklist */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-3">
                    <h3 className="font-extrabold text-sm text-neutral-900 dark:text-white flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      <span>Technical SEO Checklist</span>
                    </h3>

                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {report.technicalChecks.map((chk) => (
                        <div key={chk.id} className="py-3 flex items-start gap-3">
                          {chk.status === 'pass' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          ) : chk.status === 'warn' ? (
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-neutral-900 dark:text-white block">
                              {chk.label}
                            </span>
                            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed block">
                              {chk.detail}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Top Performing Group Pages */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xs space-y-3">
                    <h3 className="font-extrabold text-sm text-neutral-900 dark:text-white flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-indigo-500" />
                      <span>Top Performing Group Pages (Live Title Check)</span>
                    </h3>

                    {report.topPerformingGroups.length === 0 ? (
                      <p className="text-xs text-neutral-400 py-6 text-center">No active groups found.</p>
                    ) : (
                      <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[420px] overflow-y-auto pr-1">
                        {report.topPerformingGroups.map((g) => (
                          <div key={g.id} className="py-2.5 flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                              <a
                                href={g.path}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline block truncate"
                              >
                                {g.resolvedTitle}
                              </a>
                              <div className="text-[10px] text-neutral-400 flex items-center gap-2 flex-wrap">
                                <span className="uppercase font-bold">{g.platform}</span>
                                <span>• {g.category}</span>
                                <span>• {g.clicks} joins</span>
                                <span>• {g.upvotes} upvotes</span>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${
                                g.titleLength >= 30 && g.titleLength <= 65
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {g.titleLength}c
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-xs text-neutral-400">
                Could not load SEO audit report. Click Refresh Live Audit to try again.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
