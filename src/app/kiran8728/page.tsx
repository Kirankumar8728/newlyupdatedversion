import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { getGroups, getNetworkStats } from '@/src/lib/groups-dal';
import { MainAppView } from '@/src/components/MainAppView';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata(): Promise<Metadata> {
  const isAdultSub = await isAdultSubdomainRequest();
  return {
    title: isAdultSub
      ? 'Adult 18+ Admin Portal | adult.grouplinks.app'
      : 'Admin Portal Login | Group Links',
    description: isAdultSub
      ? 'Isolated Adult 18+ Master Admin Portal for adult.grouplinks.app.'
      : 'Admin Portal restricted access.',
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function Kiran8728Page() {
  const isAdultSub = await isAdultSubdomainRequest();

  const [groupsResult, stats] = await Promise.all([
    getGroups({
      limit: 25,
      sort: 'newest',
      showAdultOnly: isAdultSub,
      includeAdult: isAdultSub,
    }),
    getNetworkStats(),
  ]);

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 font-sans">
          {isAdultSub ? 'Opening Adult 18+ Admin Portal...' : 'Opening Admin Portal...'}
        </div>
      }
    >
      <MainAppView
        initialGroups={groupsResult.groups}
        initialTotalCount={groupsResult.total}
        initialStats={stats}
        autoOpenAdmin={true}
        hideAdultContent={!isAdultSub}
      />
    </Suspense>
  );
}
