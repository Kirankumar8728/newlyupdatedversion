import React from 'react';
import Link from 'next/link';
import { Metadata } from 'next';
import { ArrowRight, BookOpen, Search, Sparkles } from 'lucide-react';
import { getPublishedBlogPosts } from '@/src/lib/blog-dal';
import { BLOG_CATEGORIES } from '@/src/lib/blog-seo';
import { buildPageMetadata, generateBreadcrumbsJsonLd, getSiteUrl } from '@/src/lib/rank';
import { Breadcrumbs } from '@/src/components/Breadcrumbs';
import { Footer } from '@/src/components/Footer';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const isAdultSub = await isAdultSubdomainRequest();
  if (isAdultSub) {
    const adultCanonical = 'https://adult.grouplinks.app/blog';
    const meta = buildPageMetadata({
      title: 'Adult 18+ Community Blog — Guides & Updates | adult.grouplinks.app',
      description:
        'Read 18+ community guides, privacy checklists, and updates published exclusively on adult.grouplinks.app.',
      pathname: '/blog',
      rawTitle: true,
      keywords: [
        'adult group links blog',
        '18+ community guides',
        'adult whatsapp group tips',
        'adult telegram channels guide',
      ],
    });
    return {
      ...meta,
      alternates: { ...(meta.alternates || {}), canonical: adultCanonical },
      openGraph: meta.openGraph ? { ...meta.openGraph, url: adultCanonical } : undefined,
    };
  }

  return buildPageMetadata({
    title: 'Group Links Blog — Community Guides, Tips & Platform Updates',
    description:
      'Read curated guides, safety checklists, and growth tips for discovering and managing WhatsApp groups, Telegram channels, Discord servers, and online communities.',
    pathname: '/blog',
    keywords: [
      'group links blog',
      'whatsapp group guides',
      'telegram channel tips',
      'discord community growth',
      'online community safety',
    ],
  });
}

function formatPublishDate(iso?: string | null): string {
  if (!iso) return 'Recently updated';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Recently updated';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default async function BlogIndexPage(props: {
  searchParams?: Promise<{ category?: string; q?: string }>;
}) {
  const searchParams = props.searchParams ? await props.searchParams : {};
  const selectedCategory = (searchParams?.category || 'all').trim();
  const query = (searchParams?.q || '').trim();

  const isAdultSub = await isAdultSubdomainRequest();
  const domainScope = isAdultSub ? 'adult' : 'main';

  const allPublished = await getPublishedBlogPosts({ domainScope });
  const filteredPosts = await getPublishedBlogPosts({
    category: selectedCategory,
    search: query,
    domainScope,
  });

  const siteUrl = isAdultSub ? 'https://adult.grouplinks.app' : getSiteUrl();
  const breadcrumbs = [{ name: 'Blog', url: '/blog' }];
  const breadcrumbJsonLd = generateBreadcrumbsJsonLd([
    { name: 'Home', url: '/' },
    { name: 'Blog', url: '/blog' },
  ]);

  const blogJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: isAdultSub ? 'adult.grouplinks.app 18+ Blog' : 'Group Links Editorial Blog',
    description: isAdultSub
      ? 'Age-restricted 18+ guides and community updates published exclusively on adult.grouplinks.app.'
      : 'Guides, community discovery tips, and safety standards from Group Links.',
    url: `${siteUrl}/blog`,
    blogPost: filteredPosts.slice(0, 20).map((post) => ({
      '@type': 'BlogPosting',
      headline: post.title,
      url: `${siteUrl}/blog/${post.slug}`,
      datePublished: post.publishedAt || post.createdAt,
      dateModified: post.updatedAt,
      description: post.seoDescription || post.excerpt,
      wordCount: post.wordCount,
    })),
  };

  const availableCategories = Array.from(
    new Set([
      ...BLOG_CATEGORIES,
      ...allPublished.map((p) => p.category).filter(Boolean),
    ])
  );

  const leadPost = filteredPosts[0] || null;
  const secondaryPosts = filteredPosts.slice(1);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(blogJsonLd) }}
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

      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-10 flex-1">
        <Breadcrumbs items={breadcrumbs} />

        {/* Editorial Hero */}
        <section className="space-y-4 border-b border-slate-800/80 pb-8">
          <h1
            className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white max-w-3xl"
            style={{ textWrap: 'balance' }}
          >
            {isAdultSub
              ? 'Adult 18+ Community Guides, Privacy & Directory Updates'
              : 'Community Guides, Safety Insights & Directory Updates'}
          </h1>
          <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
            {isAdultSub
              ? 'Age-restricted 18+ community guides, safety checklists, and announcements published exclusively on adult.grouplinks.app.'
              : 'Practical playbooks for finding verified WhatsApp groups, growing Telegram channels, moderating Discord servers, and staying safe across public social communities.'}
          </p>

          {/* Filter & Search Bar */}
          <div className="pt-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                href="/blog"
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  selectedCategory === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
                }`}
              >
                All Articles
              </Link>
              {availableCategories.map((cat) => (
                <Link
                  key={cat}
                  href={`/blog?category=${encodeURIComponent(cat)}`}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    selectedCategory.toLowerCase() === cat.toLowerCase()
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
                  }`}
                >
                  {cat}
                </Link>
              ))}
            </div>

            <form action="/blog" method="GET" className="relative sm:w-64 shrink-0">
              {selectedCategory !== 'all' && (
                <input type="hidden" name="category" value={selectedCategory} />
              )}
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                name="q"
                defaultValue={query}
                placeholder="Search articles..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </form>
          </div>
        </section>

        {filteredPosts.length === 0 ? (
          <section className="py-16 px-6 rounded-2xl border border-slate-800 bg-slate-900/40 text-center space-y-4">
            <BookOpen className="w-10 h-10 text-indigo-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">
              {query || selectedCategory !== 'all'
                ? 'No matching articles found'
                : 'New Editorial Guides Coming Soon'}
            </h2>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              {query || selectedCategory !== 'all'
                ? 'Try clearing your search filter or browsing all blog categories.'
                : isAdultSub
                ? 'Articles published from the adult.grouplinks.app Master Admin Panel will appear here automatically.'
                : 'Articles published from the grouplinks.app Master Admin Panel will appear here automatically.'}
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              {(query || selectedCategory !== 'all') && (
                <Link
                  href="/blog"
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold transition-colors"
                >
                  View All Posts
                </Link>
              )}
              <Link
                href="/"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors"
              >
                Explore Verified Communities
              </Link>
            </div>
          </section>
        ) : (
          <div className="space-y-12">
            {/* Lead Featured Story */}
            {leadPost && (
              <article className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch rounded-2xl border border-slate-800 bg-slate-900/50 overflow-hidden">
                <Link
                  href={`/blog/${leadPost.slug}`}
                  className="lg:col-span-6 block bg-slate-900 min-h-[240px] lg:min-h-[340px] relative overflow-hidden"
                >
                  {leadPost.coverImage ? (
                    <img
                      src={leadPost.coverImage}
                      alt={leadPost.coverImageAlt || leadPost.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 text-center">
                      <Sparkles className="w-8 h-8 text-indigo-400 mb-3" />
                      <span className="text-xs font-semibold text-slate-400">
                        Group Links Editorial
                      </span>
                    </div>
                  )}
                </Link>

                <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between space-y-5">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-indigo-400">{leadPost.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatPublishDate(leadPost.publishedAt || leadPost.updatedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{leadPost.readingTimeMinutes} min read</span>
                    </div>

                    <h2
                      className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight"
                      style={{ textWrap: 'balance' }}
                    >
                      <Link
                        href={`/blog/${leadPost.slug}`}
                        className="hover:text-indigo-400 transition-colors"
                      >
                        {leadPost.title}
                      </Link>
                    </h2>

                    {leadPost.excerpt && (
                      <p className="text-sm sm:text-base text-slate-300 leading-relaxed line-clamp-3">
                        {leadPost.excerpt}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-4 border-t border-slate-800/80">
                    <span className="text-xs text-slate-400">By {leadPost.authorName}</span>
                    <Link
                      href={`/blog/${leadPost.slug}`}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-400 hover:text-indigo-300 transition-colors whitespace-nowrap"
                    >
                      <span>Read Full Guide</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </article>
            )}

            {/* Secondary Articles Grid */}
            {secondaryPosts.length > 0 && (
              <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {secondaryPosts.map((post) => (
                  <article
                    key={post.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/40 overflow-hidden hover:border-slate-700 transition-colors"
                  >
                    <div>
                      <Link
                        href={`/blog/${post.slug}`}
                        className="block aspect-[16/10] bg-slate-900 overflow-hidden border-b border-slate-800"
                      >
                        {post.coverImage ? (
                          <img
                            src={post.coverImage}
                            alt={post.coverImageAlt || post.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 to-indigo-950/60">
                            <BookOpen className="w-7 h-7 text-indigo-400/70" />
                          </div>
                        )}
                      </Link>

                      <div className="p-5 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          <span className="font-semibold text-indigo-400">{post.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatPublishDate(post.publishedAt || post.updatedAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{post.readingTimeMinutes} min read</span>
                        </div>

                        <h3
                          className="text-lg font-extrabold text-white leading-snug"
                          style={{ textWrap: 'balance' }}
                        >
                          <Link
                            href={`/blog/${post.slug}`}
                            className="hover:text-indigo-400 transition-colors"
                          >
                            {post.title}
                          </Link>
                        </h3>

                        {post.excerpt && (
                          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed line-clamp-3">
                            {post.excerpt}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                      <span>{post.authorName}</span>
                      <Link
                        href={`/blog/${post.slug}`}
                        className="font-bold text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>Read</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </article>
                ))}
              </section>
            )}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
