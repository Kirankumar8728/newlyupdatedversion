import React, { Suspense, cache } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getGroups, getNetworkStats } from '@/src/lib/groups-dal';
import { 
  buildPageMetadata, 
  generateCollectionPageJsonLd, 
  generateBreadcrumbsJsonLd 
} from '@/src/lib/rank';
import { evaluateTaxonomyIndexability } from '@/src/lib/google-quality-gate';
import { MainAppView } from '@/src/components/MainAppView';
import { resolveLanguageFromSlug, languageToSlug } from '@/src/utils/helpers';
import { Language } from '@/src/types';
import { SEOManager } from '@/src/lib/seo-manager';

export const revalidate = 60;

interface LanguagePageProps {
  params: Promise<{ slug: string }>;
}

const getCachedLanguageGroups = cache(async (language: Language) => {
  return await getGroups({ language, limit: 20, pageSize: 20, cardFieldsOnly: true });
});

export async function generateMetadata({ params }: LanguagePageProps): Promise<Metadata> {
  const { slug } = await params;
  const language = resolveLanguageFromSlug(slug);

  if (!language) {
    return buildPageMetadata({
      title: 'Language Not Found',
      description: 'The requested language collection could not be found.',
      noIndex: true,
    });
  }

  const canonicalSlug = languageToSlug(language);
  const seo = SEOManager.resolveLanguage(language);
  const groupsResult = await getCachedLanguageGroups(language as Language);
  const isIndexable = evaluateTaxonomyIndexability('language', groupsResult.total);

  return buildPageMetadata({
    title: seo.title,
    description: seo.description,
    pathname: `/language/${canonicalSlug}`,
    rawTitle: true,
    noIndex: !isIndexable,
  });
}

export default async function LanguagePage({ params }: LanguagePageProps) {
  const { slug } = await params;
  const language = resolveLanguageFromSlug(slug);

  if (!language) {
    notFound();
  }

  const canonicalSlug = languageToSlug(language);

  const [groupsResult, stats] = await Promise.all([
    getCachedLanguageGroups(language as Language),
    getNetworkStats(),
  ]);

  const breadcrumbs = [
    { name: 'Languages', url: '/' },
    { name: `${language} Groups`, url: `/language/${canonicalSlug}` }
  ];

  const collectionJsonLd = generateCollectionPageJsonLd(
    `${language} Groups & Communities | Active Chat Links`,
    `Discover and join active ${language} speaking groups across WhatsApp, Telegram, Discord, Signal, Facebook, and Reddit.`,
    `/language/${canonicalSlug}`,
    groupsResult.groups
  );

  const breadcrumbsJsonLd = generateBreadcrumbsJsonLd([
    { name: 'Home', url: '/' },
    { name: `${language} Groups`, url: `/language/${canonicalSlug}` },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbsJsonLd) }}
      />
      <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">Loading {language} groups...</div>}>
        <MainAppView
          initialGroups={groupsResult.groups}
          initialTotalCount={groupsResult.total}
          initialStats={stats}
          initialLanguage={language as Language}
          pageHeading={`${language} Language Groups & Communities`}
          pageDescription={`Browse verified ${language} chat groups, discover active channels in ${language}, and converse with native speakers worldwide.`}
          showBreadcrumbs={true}
          breadcrumbs={breadcrumbs}
        />
      </Suspense>
    </>
  );
}
