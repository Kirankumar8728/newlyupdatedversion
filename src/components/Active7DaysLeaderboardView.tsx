'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Crown,
  Flame,
  Trophy,
  ArrowUp,
  Share2,
  Check,
  RefreshCw,
  Calendar,
  ArrowRight,
  Users,
  Sparkles,
} from 'lucide-react';
import { Group, Platform } from '@/src/types';
import {
  PLATFORM_CONFIGS,
  formatMemberCount,
  isAdultGroup,
  getPlatformJoinButtonClasses,
  getUpvotedGroupIds,
  toggleUserUpvoteGroup,
  optimizeImageUrl,
  handleGroupImageError,
  getGroupUrlPath,
  getGroupJoinPath,
  categoryToSlug,
} from '@/src/utils/helpers';
import { PlatformIcon } from './PlatformIcon';
import { Header } from './Header';
import { Footer } from './Footer';
import { useAuth } from './AuthProvider';
import { BookmarksDrawer } from './BookmarksDrawer';
import { UserDashboardView } from './UserDashboardView';
import { AuthModal } from './AuthModal';

interface Active7DaysLeaderboardViewProps {
  initialGroups: (Group & { rank7d?: number; score7d?: number })[];
  initialChampion: Group | null;
}

const PLATFORMS: (Platform | 'all')[] = [
  'all',
  'whatsapp',
  'telegram',
  'discord',
  'facebook',
  'reddit',
  'signal',
  'snapchat',
  'instagram',
];

export const Active7DaysLeaderboardView: React.FC<Active7DaysLeaderboardViewProps> = ({
  initialGroups = [],
  initialChampion = null,
}) => {
  const [groups, setGroups] = useState<(Group & { rank7d?: number; score7d?: number })[]>(
    Array.isArray(initialGroups) ? initialGroups : []
  );
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | 'all'>('all');
  const [upvotedIds, setUpvotedIds] = useState<string[]>([]);
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const { user: currentUser, setUser } = useAuth();
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isUserDashboardOpen, setIsUserDashboardOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);

  useEffect(() => {
    setUpvotedIds(getUpvotedGroupIds());
    try {
      const stored = localStorage.getItem('nexus_bookmarks');
      if (stored) setBookmarkedIds(JSON.parse(stored));
      document.documentElement.classList.add('dark');
    } catch {}
  }, []);

  const handleRefresh = async (platformOverride?: Platform | 'all') => {
    const plat = platformOverride ?? selectedPlatform;
    setIsRefreshing(true);
    try {
      const url = plat !== 'all' ? `/api/groups/active7days?platform=${plat}` : '/api/groups/active7days';
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.groups)) {
          setGroups(data.groups);
        }
      }
    } catch {} finally {
      setIsRefreshing(false);
    }
  };

  const handleUpvote = async (group: Group) => {
    const isAlreadyUpvoted = upvotedIds.includes(group.id);
    const action = isAlreadyUpvoted ? 'remove' : 'add';
    const result = toggleUserUpvoteGroup(group.id);
    setUpvotedIds(result.upvotedIds);

    setGroups((prev) =>
      prev.map((g) =>
        g.id === group.id
          ? {
              ...g,
              upvotes: action === 'add' ? (g.upvotes || 0) + 1 : Math.max(0, (g.upvotes || 0) - 1),
              score7d: (g.score7d || 0) + (action === 'add' ? 1 : -1),
            }
          : g
      )
    );

    try {
      await fetch(`/api/groups/${group.id}/upvote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
    } catch {}
  };

  const handleShare = async (group: Group) => {
    try {
      const url = `${window.location.origin}${getGroupUrlPath(group)}`;
      await navigator.clipboard.writeText(url);
      setCopiedGroupId(group.id);
      setTimeout(() => setCopiedGroupId(null), 2500);
      await fetch(`/api/groups/${group.id}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'copy' }),
      }).catch(() => {});
    } catch {}
  };

  const filteredGroups =
    selectedPlatform === 'all'
      ? groups
      : groups.filter((g) => (g.platform || '').toLowerCase() === selectedPlatform);

  const champion = filteredGroups[0] || initialChampion;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between">
      <Header
        activeTab="leaderboard"
        setActiveTab={() => {
          if (typeof window !== 'undefined') window.location.href = '/';
        }}
        searchQuery=""
        setSearchQuery={() => {}}
        onOpenBookmarks={() => setIsBookmarksOpen(true)}
        bookmarkCount={bookmarkedIds.length}
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        currentUser={currentUser}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onOpenDashboard={() => {
          if (currentUser) {
            setIsUserDashboardOpen(true);
          } else {
            setIsAuthModalOpen(true);
          }
        }}
      />

      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8 flex-1">
        {/* Hero & Mode Switcher */}
        <section className="rounded-3xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/80 via-slate-900 to-slate-950 p-6 sm:p-8 space-y-5 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-400">
                <Trophy className="w-4 h-4 text-indigo-400" />
                <span>7-Day Popularity Rankings · Rolling Weekly Window</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                7-Day Active Communities &amp; Weekly Rankings
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                Rankings update continuously from verified 7-day member joins, upvotes, shares, ratings, and comments. The #1 weekly champion earns featured placement in{' '}
                <strong className="text-indigo-300">20th place on the Home Page</strong>!
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/active24hours"
                prefetch={false}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-sm transition-all"
              >
                <Flame className="w-4 h-4 fill-white" />
                <span>24-Hour Ranking (#3 Home)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>

              <button
                type="button"
                onClick={() => handleRefresh()}
                disabled={isRefreshing}
                className="px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:border-indigo-400 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Platform Filter Pills */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
            {PLATFORMS.map((plat) => (
              <button
                key={plat}
                type="button"
                onClick={() => {
                  setSelectedPlatform(plat);
                  handleRefresh(plat);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition-all cursor-pointer ${
                  selectedPlatform === plat
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
                }`}
              >
                {plat === 'all' ? 'All Platforms' : PLATFORM_CONFIGS[plat]?.name || plat}
              </button>
            ))}
          </div>
        </section>

        {/* Weekly #1 Champion Card */}
        {champion && (
          <section className="rounded-3xl border border-indigo-400/40 bg-gradient-to-r from-indigo-950/70 via-slate-900 to-sky-950/60 p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-lg">
            <div className="flex items-start gap-4 min-w-0">
              <img
                src={optimizeImageUrl(champion.imageUrl, 128, 80, champion.category, champion.title, false)}
                alt={champion.title}
                referrerPolicy="no-referrer"
                onError={(e) => handleGroupImageError(e, champion, false)}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-indigo-400/60 shrink-0"
              />
              <div className="min-w-0 space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[11px] font-extrabold">
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  <span>#1 Weekly Leader · Featured in 20th Place on Home Page</span>
                </div>
                <h2 className="text-xl font-black text-white truncate">
                  <Link href={getGroupUrlPath(champion)} className="hover:text-indigo-300 transition-colors">
                    {champion.title}
                  </Link>
                </h2>
                <p className="text-xs text-slate-300 line-clamp-2 max-w-2xl">
                  {champion.description || `Top-performing ${champion.category} community over the last 7 days.`}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-0.5">
                  <span className="inline-flex items-center gap-1 font-semibold text-indigo-300">
                    <Sparkles className="w-3 h-3" />
                    {(champion as any).score7d ?? champion.upvotes ?? 0} pts (7d)
                  </span>
                  <Link
                    href={isAdultGroup(champion) ? '/adult-groups' : `/category/${categoryToSlug(champion.category)}`}
                    className="hover:text-white transition-colors"
                  >
                    {champion.category}
                  </Link>
                  <span>{champion.region}</span>
                  <span>{champion.language}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleUpvote(champion)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
                  upvotedIds.includes(champion.id)
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700'
                }`}
              >
                <ArrowUp className="w-3.5 h-3.5" />
                <span>{upvotedIds.includes(champion.id) ? 'Upvoted' : 'Upvote'}</span>
              </button>

              <Link
                href={getGroupUrlPath(champion)}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 ${getPlatformJoinButtonClasses(champion.platform)}`}
              >
                <span>View Group</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </section>
        )}

        {/* Full 7-Day Rankings List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-indigo-400" />
              <span>Top {filteredGroups.length} Communities (7-Day Rolling Score)</span>
            </h2>
            <span className="text-xs text-slate-400">Updated live</span>
          </div>

          {filteredGroups.length === 0 ? (
            <div className="p-12 rounded-2xl border border-slate-800 bg-slate-900/40 text-center space-y-3">
              <Trophy className="w-9 h-9 text-indigo-400 mx-auto" />
              <p className="text-sm text-slate-300 font-semibold">No communities matched this platform filter yet.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredGroups.map((group, idx) => {
                const rankNum = group.rank7d || idx + 1;
                const scoreNum = group.score7d ?? group.upvotes ?? 0;
                const isUpvoted = upvotedIds.includes(group.id);
                return (
                  <article
                    key={group.id}
                    className="p-4 rounded-2xl border border-slate-800 bg-slate-900/60 hover:border-indigo-500/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm tabular-nums shrink-0 ${
                          rankNum === 1
                            ? 'bg-amber-500 text-amber-950'
                            : rankNum === 2
                            ? 'bg-slate-300 text-slate-900'
                            : rankNum === 3
                            ? 'bg-orange-500/80 text-white'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        #{rankNum}
                      </div>

                      <img
                        src={optimizeImageUrl(group.imageUrl, 96, 75, group.category, group.title, false)}
                        alt={group.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => handleGroupImageError(e, group, false)}
                        className="w-12 h-12 rounded-xl object-cover border border-slate-700 shrink-0"
                      />

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <PlatformIcon platform={group.platform} className="w-4 h-4 shrink-0" />
                          <Link
                            href={getGroupUrlPath(group)}
                            className="font-bold text-sm sm:text-base text-white hover:text-indigo-400 transition-colors truncate"
                          >
                            {group.title}
                          </Link>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-400 mt-0.5">
                          <span className="font-bold text-indigo-300 tabular-nums">{scoreNum} pts (7d)</span>
                          <span>·</span>
                          <span>{group.category}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3 h-3" />
                            {formatMemberCount(group.memberCount)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUpvote(group)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer border ${
                          isUpvoted
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                        }`}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                        <span>{isUpvoted ? 'Upvoted' : 'Upvote'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleShare(group)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        {copiedGroupId === group.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedGroupId === group.id ? 'Copied' : 'Share'}</span>
                      </button>

                      <Link
                        href={getGroupJoinPath(group)}
                        className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <span>Open</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <Footer />

      <BookmarksDrawer
        isOpen={isBookmarksOpen}
        onClose={() => setIsBookmarksOpen(false)}
        savedGroups={groups.filter((g) => bookmarkedIds.includes(g.id))}
        onRemoveBookmark={(groupToRemove) => {
          const next = bookmarkedIds.filter((b) => b !== groupToRemove.id);
          setBookmarkedIds(next);
          try {
            localStorage.setItem('nexus_bookmarks', JSON.stringify(next));
          } catch {}
        }}
        onOpenDetails={(g) => {
          if (typeof window !== 'undefined') window.location.href = getGroupUrlPath(g);
        }}
        onJoinClick={(g) => {
          if (typeof window !== 'undefined') window.location.href = getGroupUrlPath(g);
        }}
      />

      {isAuthModalOpen && (
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          onSuccess={() => {
            setIsAuthModalOpen(false);
            setIsUserDashboardOpen(true);
          }}
        />
      )}

      {isUserDashboardOpen && currentUser && (
        <div className="fixed inset-0 z-50 h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col bg-neutral-50 dark:bg-neutral-950">
          <UserDashboardView
            initialUser={currentUser}
            onNavigateHome={() => setIsUserDashboardOpen(false)}
            onLogout={() => {
              setIsUserDashboardOpen(false);
              if (setUser) setUser(null);
            }}
            onClose={() => setIsUserDashboardOpen(false)}
          />
        </div>
      )}
    </div>
  );
};
