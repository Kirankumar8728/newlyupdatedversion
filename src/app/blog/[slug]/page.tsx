import React from 'react';
import Link from 'next/link';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import { getBlogPostBySlug, getPublishedBlogPosts } from '@/src/lib/blog-dal';
import { extractFirstParagraphText } from '@/src/lib/blog-seo';
import { buildPageMetadata, generateBreadcrumbsJsonLd, getSiteUrl } from '@/src/lib/rank';
import { SEOManager } from '@/src/lib/seo-manager';
import { Breadcrumbs } from '@/src/components/Breadcrumbs';
import { Footer } from '@/src/components/Footer';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

export const dynamic = 'force-dynamic';

function formatArticleDate(iso?: string | null): string {
  if (!iso) return 'Recently updated';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Recently updated';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const isAdultSub = await isAdultSubdomainRequest();
  const post = await getBlogPostBySlug(slug, false, isAdultSub ? 'adult' : 'main');

  if (!post) {
    return buildPageMetadata({
      title: 'Article Not Found',
      description: 'The requested article could not be found on Group Links Blog.',
      pathname: `/blog/${slug}`,
      noIndex: true,
    });
  }

  const resolvedSeo = SEOManager.resolveBlogPost({
    title: post.title,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    excerpt: post.excerpt || extractFirstParagraphText(post.content),
    category: post.category,
    authorName: post.authorName,
  });

  const baseOrigin = isAdultSub ? 'https://adult.grouplinks.app' : getSiteUrl();
  const blogDiscoverImage =
    post.coverImage && post.coverImage.startsWith('http')
      ? post.coverImage
      : `${baseOrigin}/api/og?type=blog&title=${encodeURIComponent(post.title.slice(0, 90))}&category=${encodeURIComponent(post.category || 'Editorial')}`;

  const meta = buildPageMetadata({
    title: resolvedSeo.title,
    description: resolvedSeo.description,
    pathname: `/blog/${post.slug}`,
    imageUrl: blogDiscoverImage,
    type: 'article',
    rawTitle: true,
    keywords: [
      ...(post.focusKeyword ? [post.focusKeyword] : []),
      ...(post.tags || []),
      post.category,
    ].filter(Boolean),
  });

  const enrichedMeta: Metadata = {
    ...meta,
    openGraph: meta.openGraph
      ? {
          ...meta.openGraph,
          type: 'article',
          publishedTime: post.publishedAt || post.createdAt,
          modifiedTime: post.updatedAt || post.publishedAt || post.createdAt,
          section: post.category || 'Guides',
          authors: [post.authorName || 'Group Links Editorial'],
        }
      : undefined,
  };

  if (isAdultSub) {
    const adultCanonical = `https://adult.grouplinks.app/blog/${post.slug}`;
    return {
      ...enrichedMeta,
      alternates: { ...(enrichedMeta.alternates || {}), canonical: adultCanonical },
      openGraph: enrichedMeta.openGraph ? { ...enrichedMeta.openGraph, url: adultCanonical } : undefined,
    };
  }

  return enrichedMeta;
}

export default async function BlogArticlePage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  const isAdultSub = await isAdultSubdomainRequest();
  const domainScope = isAdultSub ? 'adult' : 'main';
  const post = await getBlogPostBySlug(slug, false, domainScope);

  if (!post) {
    notFound();
  }

  const allPublished = await getPublishedBlogPosts({ limit: 8, domainScope });
  const relatedPosts = allPublished
    .filter((item) => item.slug !== post.slug)
    .slice(0, 3);

  const siteUrl = isAdultSub ? 'https://adult.grouplinks.app' : getSiteUrl();
  const canonicalUrl = `${siteUrl}/blog/${post.slug}`;

  const breadcrumbs = [
    { name: 'Blog', url: '/blog' },
    { name: post.title, url: `/blog/${post.slug}` },
  ];

  const breadcrumbJsonLd = generateBreadcrumbsJsonLd([
    { name: 'Home', url: '/' },
    { name: 'Blog', url: '/blog' },
    { name: post.title, url: `/blog/${post.slug}` },
  ]);

  const articleHeroImage = post.coverImage
    ? post.coverImage.startsWith('http')
      ? post.coverImage
      : `${siteUrl}${post.coverImage}`
    : `${siteUrl}/api/og?type=blog&title=${encodeURIComponent(post.title.slice(0, 90))}&category=${encodeURIComponent(post.category || 'Editorial')}`;

  const articleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.seoDescription || post.excerpt || extractFirstParagraphText(post.content),
    image: [
      {
        '@type': 'ImageObject',
        url: articleHeroImage,
        width: 1200,
        height: 630,
      },
    ],
    datePublished: post.publishedAt || post.createdAt,
    dateModified: post.updatedAt || post.publishedAt || post.createdAt,
    wordCount: post.wordCount,
    articleSection: post.category,
    inLanguage: 'en',
    isAccessibleForFree: true,
    keywords: [...(post.focusKeyword ? [post.focusKeyword] : []), ...(post.tags || [])].join(', '),
    author: {
      '@type': 'Person',
      name: post.authorName || 'Group Links Editorial',
      url: `${siteUrl}/editorial-standards`,
    },
    publisher: {
      '@type': 'Organization',
      name: 'Group Links',
      url: siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/pwa-512x512.png`,
        width: 512,
        height: 512,
      },
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl,
    },
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
      />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <Link
            href="/"
            className="text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            {isAdultSub ? (
              <>
                Adult<span className="text-rose-400">GroupLinks</span>
              </>
            ) : (
              <>
                Group<span className="text-indigo-400">Links</span>
              </>
            )}
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-300">
            <Link href="/" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              {isAdultSub ? '18+ Groups' : 'Explore'}
            </Link>
            {!isAdultSub && (
              <>
                <Link href="/categories" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
                  Categories
                </Link>
                <Link href="/active24hours" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
                  24H Trending
                </Link>
              </>
            )}
            <Link
              href="/blog"
              className={`${isAdultSub ? 'text-rose-400' : 'text-indigo-400'} whitespace-nowrap shrink-0`}
            >
              Blog
            </Link>
          </nav>

          <Link
            href="/submit-group"
            className={`px-4 py-2 rounded-xl text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              isAdultSub ? 'bg-rose-600 hover:bg-rose-500' : 'bg-indigo-600 hover:bg-indigo-500'
            }`}
          >
            Submit Group
          </Link>
        </div>
      </header>

      <main className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-10 flex-1">
        <Breadcrumbs items={breadcrumbs} />

        <article className="space-y-8">
          {/* Article Header */}
          <header className="space-y-4 border-b border-slate-800/80 pb-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Link
                href={`/blog?category=${encodeURIComponent(post.category)}`}
                className="font-semibold text-indigo-400 hover:underline"
              >
                {post.category}
              </Link>
              <span aria-hidden="true">·</span>
              <time dateTime={post.publishedAt || post.updatedAt}>
                {formatArticleDate(post.publishedAt || post.updatedAt)}
              </time>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{post.readingTimeMinutes} min read</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{post.wordCount.toLocaleString()} words</span>
            </div>

            <h1
              className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-tight"
              style={{ textWrap: 'balance' }}
            >
              {post.title}
            </h1>

            {post.excerpt && (
              <p className="text-base sm:text-xl text-slate-300 leading-relaxed max-w-3xl">
                {post.excerpt}
              </p>
            )}

            <div className="text-xs text-slate-400 pt-1">
              Written by <strong className="text-slate-200">{post.authorName}</strong>
            </div>
          </header>

          {/* Featured Cover Image */}
          {post.coverImage && (
            <figure className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-900">
              <img
                src={post.coverImage}
                alt={post.coverImageAlt || post.title}
                referrerPolicy="no-referrer"
                className="w-full max-h-[520px] object-cover"
              />
              {post.coverImageAlt && (
                <figcaption className="px-4 py-2.5 text-xs text-slate-400 border-t border-slate-800/80">
                  {post.coverImageAlt}
                </figcaption>
              )}
            </figure>
          )}

          {/* Editorial Body Content */}
          <div
            className="max-w-3xl mx-auto text-base sm:text-[17px] text-slate-200 leading-relaxed space-y-5 [&_h2]:text-2xl [&_h2]:sm:text-3xl [&_h2]:font-extrabold [&_h2]:text-white [&_h2]:tracking-tight [&_h2]:pt-6 [&_h3]:text-xl [&_h3]:font-bold [&_h3]:text-white [&_h3]:pt-4 [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:space-y-2 [&_blockquote]:border [&_blockquote]:border-slate-800 [&_blockquote]:bg-slate-900/70 [&_blockquote]:rounded-2xl [&_blockquote]:px-6 [&_blockquote]:py-4 [&_blockquote]:italic [&_blockquote]:text-slate-200 [&_a]:text-indigo-400 [&_a]:underline [&_a:hover]:text-indigo-300 [&_figure]:my-7 [&_img]:rounded-2xl [&_img]:border [&_img]:border-slate-800 [&_img]:max-w-full [&_img]:h-auto [&_figcaption]:text-xs [&_figcaption]:text-slate-400 [&_figcaption]:mt-2.5"
            dangerouslySetInnerHTML={{ __html: post.content }}
          />

          {/* Tags */}
          {post.tags && post.tags.length > 0 && (
            <div className="max-w-3xl mx-auto pt-6 border-t border-slate-800/80 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-slate-300">Topics:</span>
              {post.tags.map((tag, idx) => (
                <React.Fragment key={tag}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>#{tag}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </article>

        {/* Directory Call to Action */}
        <section className="p-6 sm:p-8 rounded-2xl border border-slate-800 bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-extrabold text-white">
              Discover Active Verified Groups
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Browse curated WhatsApp groups, Telegram channels, and Discord communities across every category.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/blog"
              className="px-4 py-2 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Articles</span>
            </Link>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Browse Directory</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* Related Posts */}
        {relatedPosts.length > 0 && (
          <section className="space-y-5 pt-4 border-t border-slate-800/80">
            <h2 className="text-xl font-extrabold text-white">More from Group Links Blog</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {relatedPosts.map((rel) => (
                <Link
                  key={rel.id}
                  href={`/blog/${rel.slug}`}
                  className="group rounded-2xl border border-slate-800 bg-slate-900/40 overflow-hidden hover:border-slate-700 transition-colors flex flex-col"
                >
                  <div className="aspect-[16/10] bg-slate-900 border-b border-slate-800 overflow-hidden">
                    {rel.coverImage ? (
                      <img
                        src={rel.coverImage}
                        alt={rel.coverImageAlt || rel.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-slate-900">
                        <BookOpen className="w-6 h-6 text-indigo-400/70" />
                      </div>
                    )}
                  </div>
                  <div className="p-4 space-y-1.5">
                    <div className="text-[11px] text-slate-400">
                      <span className="text-indigo-400 font-semibold">{rel.category}</span>
                      <span className="mx-1.5">·</span>
                      <span className="tabular-nums">{rel.readingTimeMinutes} min read</span>
                    </div>
                    <h3 className="text-sm font-bold text-white group-hover:text-indigo-400 transition-colors line-clamp-2">
                      {rel.title}
                    </h3>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
