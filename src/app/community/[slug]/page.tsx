import React, { Suspense, cache } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getGroupBySlug, getRelatedGroups, getGroupPopularityRank } from '@/src/lib/groups-dal';
import { buildPageMetadata, generateGroupJsonLd, generateBreadcrumbsJsonLd } from '@/src/lib/rank';
import { evaluateGroupIndexability } from '@/src/lib/google-quality-gate';
import { GroupDetailPage } from '@/src/components/GroupDetailPage';
import { getGroupUrlPath, getRedditDisplayTitle, getRedditCommunitySubtitle } from '@/src/utils/helpers';
import { SEOManager } from '@/src/lib/seo-manager';

export const revalidate = 60;

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

const getCachedGroup = cache(async (slug: string) => {
  return await getGroupBySlug(slug);
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const group = await getCachedGroup(slug);

  if (!group || group.isExpired || group.isActive === false) {
    return buildPageMetadata({
      title: 'Community Not Found',
      description: 'The requested Reddit community could not be found on Group Links.',
      noIndex: true,
    });
  }

  const quality = evaluateGroupIndexability(group);
  const canonicalPath = getGroupUrlPath(group);
  const displayTitle = getRedditDisplayTitle(group);
  const subtitle = getRedditCommunitySubtitle(group);
  const seo = SEOManager.resolveDetail(group, undefined, displayTitle);

  return buildPageMetadata({
    title: seo.title,
    description: seo.description || `${subtitle}. Explore active discussions and community guidelines on Reddit.`,
    imageUrl: group.imageUrl,
    pathname: canonicalPath,
    rawTitle: true,
    noIndex: !quality.indexable,
  });
}

export default async function CommunityPage({ params }: PageProps) {
  const { slug } = await params;
  const group = await getCachedGroup(slug);

  if (!group || group.isExpired || group.isActive === false) {
    notFound();
  }

  const [relatedGroups, popularityRank] = await Promise.all([
    getRelatedGroups(group, 6),
    getGroupPopularityRank(group.id).catch(() => null),
  ]);
  const jsonLd = generateGroupJsonLd(group);
  const canonicalPath = getGroupUrlPath(group);
  const breadcrumbJsonLd = generateBreadcrumbsJsonLd([
    { name: 'Home', url: '/' },
    { name: 'Reddit Communities', url: '/reddit-communities' },
    { name: group.title, url: canonicalPath },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">Loading Reddit Community...</div>}>
        <GroupDetailPage
          group={group}
          relatedGroups={relatedGroups}
          initialPopularityRank={popularityRank}
        />
      </Suspense>
    </>
  );
}
