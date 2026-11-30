'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Flame,
  Trophy,
  TrendingUp,
  Clock,
  Calendar,
  ArrowUp,
  Share2,
  Check,
  RefreshCw,
  ArrowRight,
  Crown,
  Sparkles,
} from 'lucide-react';
import { Group } from '@/src/types';
import { hasUserUpvotedGroup, toggleUserUpvoteGroup } from '@/src/utils/helpers';
import type { GroupPopularityRankSummary } from '@/src/lib/groups-dal';

interface GroupPopularityRankCardProps {
  group: Group;
  initialRank?: GroupPopularityRankSummary | null;
  onRankInteraction?: () => void;
}

export const GroupPopularityRankCard: React.FC<GroupPopularityRankCardProps> = ({
  group,
  initialRank = null,
  onRankInteraction,
}) => {
  const [rank, setRank] = useState<GroupPopularityRankSummary | null>(initialRank);
  const [loading, setLoading] = useState(!initialRank);
  const [refreshing, setRefreshing] = useState(false);
  const [isUpvoted, setIsUpvoted] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const fetchLiveRank = useCallback(async (silent = false) => {
    if (!group?.id) return;
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(group.id)}/rank`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.rank) {
          setRank(data.rank);
        }
      }
    } catch {
      // keep existing rank
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [group?.id]);

  useEffect(() => {
    setIsUpvoted(hasUserUpvotedGroup(group.id));
    if (!initialRank) {
      fetchLiveRank(true);
    }
  }, [group.id, initialRank, fetchLiveRank]);

  const handleQuickUpvote = async () => {
    const result = toggleUserUpvoteGroup(group.id);
    setIsUpvoted(result.isUpvoted);
    try {
      await fetch(`/api/groups/${encodeURIComponent(group.id)}/upvote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: result.isUpvoted ? 'add' : 'remove' }),
      });
      await fetchLiveRank(true);
      onRankInteraction?.();
    } catch {}
  };

  const handleQuickShare = async () => {
    try {
      const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
      if (shareUrl && navigator?.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
      await fetch(`/api/groups/${encodeURIComponent(group.id)}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'copy' }),
      }).catch(() => {});
      await fetchLiveRank(true);
      onRankInteraction?.();
    } catch {}
  };

  const fallbackRank: GroupPopularityRankSummary = rank || {
    groupId: group.id,
    rank24h: 1,
    score24h: group.activity24h?.score || group.dailyRankScore || 0,
    leader24hScore: Math.max(10, group.activity24h?.score || 10),
    pointsNeededForHome3rd: 10,
    chance24hPercent: 25,
    isHome3rdQualified: false,
    totalContenders24h: 50,
    cycle24hRemaining: '24h live cycle',
    rank7d: 1,
    score7d: (group.upvotes || 0) + (group.clicks || 0),
    leader7dScore: Math.max(25, (group.upvotes || 0) + (group.clicks || 0)),
    pointsNeededForHome20th: 15,
    chance7dPercent: 30,
    isHome20thQualified: false,
    totalContenders7d: 50,
  };

  return (
    <section
      id="popularity-rank"
      aria-labelledby="popularity-rank-heading"
      className="rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-gradient-to-r from-amber-500/10 via-indigo-500/5 to-emerald-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-amber-500" />
            <h2
              id="popularity-rank-heading"
              className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-white"
            >
              Popularity Rank &amp; Home Page Spotlight Chance
            </h2>
          </div>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Live 24-hour and 7-day ranking tracker for <strong className="text-neutral-800 dark:text-neutral-200">{group.title}</strong>. Upvotes, joins, shares, ratings &amp; comments boost rank automatically.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchLiveRank(false)}
          disabled={refreshing}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:border-amber-500 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-amber-500' : ''}`} />
          <span>{refreshing ? 'Updating...' : 'Refresh Rank'}</span>
        </button>
      </div>

      {/* Body: 2-Column 24H vs 7D Cards */}
      <div className="p-5 sm:p-6 space-y-5">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
            <div className="h-44 rounded-2xl bg-neutral-100 dark:bg-neutral-800/70" />
            <div className="h-44 rounded-2xl bg-neutral-100 dark:bg-neutral-800/70" />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 24-Hour Popularity Rank -> 3rd Place on Home Page */}
            <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-50/90 via-white to-orange-50/60 dark:from-amber-950/30 dark:via-neutral-900 dark:to-orange-950/20 border border-amber-200/80 dark:border-amber-800/60 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    <Flame className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                    <span>24-Hour Popularity Rank</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-neutral-900 dark:text-white tabular-nums">
                      #{fallbackRank.rank24h}
                    </span>
                    <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      of {fallbackRank.totalContenders24h.toLocaleString()} active
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-extrabold tabular-nums">
                    {fallbackRank.score24h} pts
                  </span>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                    <Clock className="w-3 h-3" />
                    <span>{fallbackRank.cycle24hRemaining}</span>
                  </div>
                </div>
              </div>

              {/* Chance to get 3rd Place on Home Page */}
              <div className="space-y-2 pt-2 border-t border-amber-200/70 dark:border-amber-900/50">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-amber-500" />
                    <span>Chance for 3rd Place on Home Page</span>
                  </span>
                  <span className="font-black text-amber-700 dark:text-amber-400 tabular-nums">
                    {fallbackRank.chance24hPercent}%
                  </span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-amber-200/60 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 via-orange-500 to-yellow-400 transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(8, fallbackRank.chance24hPercent))}%` }}
                  />
                </div>

                <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  {fallbackRank.isHome3rdQualified ? (
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      Currently #1 in 24H Ranking — Featured in 3rd Place on the Home Page!
                    </strong>
                  ) : (
                    <>
                      Needs{' '}
                      <strong className="text-neutral-900 dark:text-white">
                        +{fallbackRank.pointsNeededForHome3rd} pts
                      </strong>{' '}
                      to claim #1 in 24H Ranking and unlock the{' '}
                      <strong className="text-amber-700 dark:text-amber-300">3rd Place Home Page</strong> spotlight.
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* 7-Day Popularity Rank -> 20th Place on Home Page */}
            <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-50/90 via-white to-sky-50/60 dark:from-indigo-950/30 dark:via-neutral-900 dark:to-sky-950/20 border border-indigo-200/80 dark:border-indigo-800/60 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                    <Trophy className="w-3.5 h-3.5 text-indigo-500" />
                    <span>7-Day Popularity Rank</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-neutral-900 dark:text-white tabular-nums">
                      #{fallbackRank.rank7d}
                    </span>
                    <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      of {fallbackRank.totalContenders7d.toLocaleString()} active
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-800 dark:text-indigo-300 text-xs font-extrabold tabular-nums">
                    {fallbackRank.score7d} pts
                  </span>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                    <Calendar className="w-3 h-3" />
                    <span>Rolling 7-day window</span>
                  </div>
                </div>
              </div>

              {/* Chance to get 20th Place on Home Page */}
              <div className="space-y-2 pt-2 border-t border-indigo-200/70 dark:border-indigo-900/50">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Chance for 20th Place on Home Page</span>
                  </span>
                  <span className="font-black text-indigo-700 dark:text-indigo-400 tabular-nums">
                    {fallbackRank.chance7dPercent}%
                  </span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-indigo-200/60 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-sky-500 to-cyan-400 transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(8, fallbackRank.chance7dPercent))}%` }}
                  />
                </div>

                <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  {fallbackRank.isHome20thQualified ? (
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      Currently #1 in 7-Day Ranking — Featured in 20th Place on the Home Page!
                    </strong>
                  ) : (
                    <>
                      Needs{' '}
                      <strong className="text-neutral-900 dark:text-white">
                        +{fallbackRank.pointsNeededForHome20th} pts
                      </strong>{' '}
                      to claim #1 in 7-Day Ranking and unlock the{' '}
                      <strong className="text-indigo-700 dark:text-indigo-300">20th Place Home Page</strong> spotlight.
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Quick Boost Actions + Dedicated 24-Hour & 7-Day Ranking Page Buttons */}
        <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleQuickUpvote}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                isUpvoted
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-neutral-100 dark:bg-neutral-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700'
              }`}
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>{isUpvoted ? 'Upvoted (+Rank)' : 'Upvote to Boost Rank'}</span>
            </button>

            <button
              type="button"
              onClick={handleQuickShare}
              className="px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer bg-neutral-100 dark:bg-neutral-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700"
            >
              {copiedShare ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Share2 className="w-3.5 h-3.5 text-indigo-500" />
              )}
              <span>{copiedShare ? 'Link Copied (+Rank)' : 'Share to Boost Rank'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Link
              href="/active24hours"
              prefetch={false}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-all"
            >
              <Flame className="w-4 h-4 fill-white" />
              <span>24-Hour Ranking</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>

            <Link
              href="/active7days"
              prefetch={false}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-all"
            >
              <Trophy className="w-4 h-4" />
              <span>7-Day Ranking</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};
