import React, { Suspense, cache } from 'react';
import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getGroupBySlug, getRelatedGroups, getGroupPopularityRank } from '@/src/lib/groups-dal';
import { buildPageMetadata, generateGroupJsonLd, generateBreadcrumbsJsonLd } from '@/src/lib/rank';
import { analyzeGroupContent, generateGroupFaqJsonLd } from '@/src/lib/group-content-analyzer';
import { GroupDetailPage } from '@/src/components/GroupDetailPage';
import { getGroupUrlPath, categoryToSlug, isAdultGroup } from '@/src/utils/helpers';
import { getContentSettings } from '@/src/lib/content-settings';
import { SEOManager } from '@/src/lib/seo-manager';

// Enable Incremental Static Regeneration (ISR) so Hostinger / LiteSpeed serve pages in <30ms from cache
export const revalidate = 60;

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

// Request-scoped memoization: Prevents generateMetadata and GroupPage from executing redundant DB queries
const getCachedGroup = cache(async (slug: string) => {
  return await getGroupBySlug(slug);
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const group = await getCachedGroup(slug);
  const settings = getContentSettings();

  if (!group) {
    return buildPageMetadata({
      title: 'Group Not Found',
      description: 'The requested social community could not be found on Group Links.',
      noIndex: true,
    });
  }

  const canonicalPath = getGroupUrlPath(group);
  const seo = SEOManager.resolveDetail(group);
  const groupIsAdult = isAdultGroup(group);
  const validGroupIcon =
    group.imageUrl && (group.imageUrl.startsWith('http://') || group.imageUrl.startsWith('https://'))
      ? group.imageUrl
      : undefined;

  const baseGroupDesc = (
    group.description?.trim() ||
    `Join the verified ${group.title} community on ${group.platform.toUpperCase()}.`
  );
  const shareClosingLine = 'Find the Best and Active Groups of Telegram and More on this Website.';
  const socialShareDescription = baseGroupDesc.includes(shareClosingLine)
    ? baseGroupDesc
    : `${baseGroupDesc} ${shareClosingLine}`;

  const meta = buildPageMetadata({
    title: seo.title,
    description: seo.description,
    imageUrl: validGroupIcon,
    pathname: canonicalPath,
    rawTitle: true,
    keywords: group.rankKeywords || [group.title, `${group.platform} group`, group.category],
  });

  const socialMeta: Metadata = {
    ...meta,
    openGraph: meta.openGraph
      ? {
          ...meta.openGraph,
          title: group.title,
          description: socialShareDescription,
          images: validGroupIcon
            ? [{ url: validGroupIcon, alt: group.title }]
            : meta.openGraph.images,
        }
      : undefined,
    twitter: meta.twitter
      ? {
          ...meta.twitter,
          card: 'summary',
          title: group.title,
          description: socialShareDescription,
          images: validGroupIcon ? [validGroupIcon] : meta.twitter.images,
        }
      : undefined,
  };

  if (groupIsAdult) {
    const adultCanonical = `https://adult.grouplinks.app${canonicalPath}`;
    return {
      ...socialMeta,
      alternates: { ...socialMeta.alternates, canonical: adultCanonical },
      openGraph: socialMeta.openGraph
        ? { ...socialMeta.openGraph, url: adultCanonical, siteName: 'Adult Group Links (18+)' }
        : undefined,
    };
  }

  return socialMeta;
}

export default async function GroupPage({ params }: PageProps) {
  const { slug } = await params;
  const group = await getCachedGroup(slug);
  const isAdultSub = await (await import('@/src/lib/subdomain')).isAdultSubdomainRequest();
  const groupIsAdult = group ? isAdultGroup(group) : false;

  if (!group || group.isExpired || group.isActive === false) {
    const categorySlug = group ? categoryToSlug(group.category || 'Tech & Programming') : 'all';
    redirect(`/category/${categorySlug}?notice=expired`);
  }

  if (groupIsAdult && !isAdultSub) {
    redirect(`https://adult.grouplinks.app/group/${group.slug || slug}`);
  }
  if (!groupIsAdult && isAdultSub) {
    redirect(`https://grouplinks.app/group/${group.slug || slug}`);
  }

  const [relatedGroups, popularityRank] = await Promise.all([
    getRelatedGroups(group, 6),
    getGroupPopularityRank(group.id).catch(() => null),
  ]);
  const jsonLd = generateGroupJsonLd(group);
  const contentAnalysis = analyzeGroupContent(group);
  const faqJsonLd = generateGroupFaqJsonLd(contentAnalysis.faqs);
  const canonicalPath = getGroupUrlPath(group);
  const breadcrumbJsonLd = generateBreadcrumbsJsonLd(
    groupIsAdult
      ? [
          { name: '18+ Groups', url: '/' },
          { name: group.title, url: canonicalPath },
        ]
      : [
          { name: 'Home', url: '/' },
          { name: `${group.platform.toUpperCase()} Groups`, url: `/${group.platform}-groups` },
          { name: group.title, url: canonicalPath },
        ]
  );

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
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
      <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">Loading Community...</div>}>
        <GroupDetailPage
          group={group}
          relatedGroups={relatedGroups}
          initialPopularityRank={popularityRank}
        />
      </Suspense>
    </>
  );
}
