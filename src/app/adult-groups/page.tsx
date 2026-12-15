import React, { Suspense } from 'react';
import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getGroups, getNetworkStats } from '@/src/lib/groups-dal';
import { AdultGroupsView } from '@/src/components/AdultGroupsView';
import { CommunitySkeletonGrid } from '@/src/components/CommunitySkeletonGrid';
import {
  buildPageMetadata,
  generateCollectionPageJsonLd,
} from '@/src/lib/rank';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata(): Promise<Metadata> {
  const adultOrigin = 'https://adult.grouplinks.app';
  const meta = buildPageMetadata({
    title: 'Adult 18+ Groups Directory | adult.grouplinks.app',
    description:
      'Browse verified adult 18+ group invite links across WhatsApp, Telegram, Discord, and more exclusively on adult.grouplinks.app.',
    pathname: '/',
    rawTitle: true,
  });

  return {
    ...meta,
    alternates: {
      ...(meta.alternates || {}),
      canonical: adultOrigin,
    },
    openGraph: meta.openGraph
      ? {
          ...meta.openGraph,
          url: adultOrigin,
          siteName: 'Adult Group Links (18+)',
        }
      : undefined,
  };
}

export default async function AdultGroupsPage() {
  const isAdultSub = await isAdultSubdomainRequest();

  // Strict domain isolation: adult groups ONLY render on adult.grouplinks.app
  if (!isAdultSub) {
    redirect('https://adult.grouplinks.app/');
  }

  const [groupsResult, stats] = await Promise.all([
    getGroups({
      showAdultOnly: true,
      includeAdult: true,
      limit: 24,
      pageSize: 24,
      sort: 'newest',
      cardFieldsOnly: true,
    }),
    getNetworkStats(),
  ]);

  const breadcrumbs = [{ name: 'Adult 18+ Groups', url: '/' }];

  const collectionJsonLd = generateCollectionPageJsonLd(
    'Adult 18+ Groups Directory | adult.grouplinks.app',
    'Browse verified adult 18+ group invite links across WhatsApp, Telegram, Discord, and more exclusively on adult.grouplinks.app.',
    '/',
    groupsResult.groups
  );

  return (
    <div className="relative">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd) }}
      />
      <Suspense fallback={<CommunitySkeletonGrid count={9} badgeText="Age-Restricted 18+" />}>
        <AdultGroupsView
          initialGroups={groupsResult.groups}
          initialTotalCount={groupsResult.total}
          initialStats={stats}
          breadcrumbs={breadcrumbs}
        />
      </Suspense>
    </div>
  );
}
