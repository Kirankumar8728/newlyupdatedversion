import React, { Suspense } from 'react';
import { get7DayTrending } from '@/src/lib/groups-dal';
import { Active7DaysLeaderboardView } from '@/src/components/Active7DaysLeaderboardView';
import { LeaderboardSkeleton } from '@/src/components/LeaderboardSkeleton';
import { buildPageMetadata, generateBreadcrumbsJsonLd } from '@/src/lib/rank';

export const metadata = buildPageMetadata({
  title: '7-Day Active Communities & Weekly Rankings | GroupLinks',
  description:
    'Live 7-day community popularity rankings based on verified member joins, upvotes, shares, ratings, and comments. Top weekly community earns 20th place on the Home Page.',
  pathname: '/active7days',
  keywords: [
    '7 days trending groups',
    'weekly community ranking',
    'top WhatsApp groups this week',
    'best Telegram channels 7 days',
    'popular Discord servers weekly',
  ],
});

export const revalidate = 30;

export default async function Active7DaysPage() {
  const trendingData = await get7DayTrending(50);
  const trendingGroups = Array.isArray(trendingData?.groups) ? trendingData.groups : [];
  const champion = trendingData?.champion || (trendingGroups.length > 0 ? trendingGroups[0] : null);

  const breadcrumbsJsonLd = generateBreadcrumbsJsonLd([
    { name: 'Home', url: '/' },
    { name: '7-Day Popularity Rankings', url: '/active7days' },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbsJsonLd) }}
      />
      <Suspense fallback={<LeaderboardSkeleton />}>
        <Active7DaysLeaderboardView
          initialGroups={trendingGroups}
          initialChampion={champion}
        />
      </Suspense>
    </>
  );
}
