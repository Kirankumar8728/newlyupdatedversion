import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin, logAdminAction, ADMIN_EMAIL } from '@/src/lib/admin-auth';
import {
  listBlogPosts,
  getBlogPostById,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
} from '@/src/lib/blog-dal';
import { BlogPostStatus } from '@/src/types/blog';

export const dynamic = 'force-dynamic';

function revalidateBlogPaths(slug?: string, oldSlug?: string) {
  try {
    revalidatePath('/blog');
    if (slug) revalidatePath(`/blog/${slug}`);
    if (oldSlug && oldSlug !== slug) revalidatePath(`/blog/${oldSlug}`);
    revalidatePath('/sitemap.xml');
    revalidatePath('/sitemap-static.xml');
    revalidatePath('/api/sitemap');
    revalidatePath('/feed.xml');
    revalidatePath('/rss.xml');
  } catch {}
}

export async function GET(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    const search = req.nextUrl.searchParams.get('search') || '';
    const statusParam = (req.nextUrl.searchParams.get('status') || 'all') as BlogPostStatus | 'all';
    const category = req.nextUrl.searchParams.get('category') || 'all';

    const allPosts = await listBlogPosts({ status: 'all', domainScope: auth.portal });
    const filteredPosts = await listBlogPosts({
      status: statusParam,
      search,
      category,
      domainScope: auth.portal,
    });

    const stats = {
      total: allPosts.length,
      published: allPosts.filter((p) => p.status === 'published').length,
      drafts: allPosts.filter((p) => p.status === 'draft').length,
      archived: allPosts.filter((p) => p.status === 'archived').length,
      totalWords: allPosts.reduce((sum, p) => sum + (Number(p.wordCount) || 0), 0),
    };

    return NextResponse.json({
      success: true,
      posts: filteredPosts,
      stats,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load blog posts.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    const body = await req.json();
    const post = await createBlogPost({
      title: body.title,
      slug: body.slug,
      excerpt: body.excerpt,
      content: body.content || '',
      coverImage: body.coverImage,
      coverImageAlt: body.coverImageAlt,
      category: body.category,
      tags: Array.isArray(body.tags)
        ? body.tags
        : typeof body.tags === 'string'
        ? body.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
        : [],
      authorName: body.authorName,
      focusKeyword: body.focusKeyword,
      seoTitle: body.seoTitle,
      seoDescription: body.seoDescription,
      status: body.status || 'draft',
      domainScope: auth.portal,
      publishedAt: body.publishedAt || null,
    });

    revalidateBlogPaths(post.slug);
    if (post.status === 'published') {
      import('@/src/lib/instant-indexing')
        .then(({ notifySearchEnginesBlogPost }) =>
          notifySearchEnginesBlogPost(post.slug, auth.portal === 'adult')
        )
        .catch(() => {});
    }

    logAdminAction(
      ADMIN_EMAIL || 'admin',
      'BLOG_POST_CREATE',
      'blog',
      post.id,
      { slug: post.slug, status: post.status, domainScope: auth.portal, wordCount: post.wordCount, seoScore: post.seoScore },
      req
    );

    const liveOrigin = auth.portal === 'adult' ? 'https://adult.grouplinks.app' : 'https://grouplinks.app';
    return NextResponse.json({
      success: true,
      message:
        post.status === 'published'
          ? `Published at ${liveOrigin}/blog/${post.slug}`
          : `Draft saved ("${post.title}")`,
      post,
    });
  } catch (err: any) {
    const status = err?.message?.includes('already exists') || err?.message?.includes('required') ? 400 : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to create blog post.' },
      { status }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    const body = await req.json();
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing blog post id.' }, { status: 400 });
    }

    const existing = await getBlogPostById(id);
    if (!existing || (existing.domainScope || 'main') !== auth.portal) {
      return NextResponse.json({ success: false, error: 'Blog post not found in this portal.' }, { status: 404 });
    }

    const oldSlug = existing.slug;
    const updated = await updateBlogPost(id, {
      title: body.title,
      slug: body.slug,
      excerpt: body.excerpt,
      content: body.content,
      coverImage: body.coverImage,
      coverImageAlt: body.coverImageAlt,
      category: body.category,
      tags:
        body.tags === undefined
          ? undefined
          : Array.isArray(body.tags)
          ? body.tags
          : typeof body.tags === 'string'
          ? body.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
          : [],
      authorName: body.authorName,
      focusKeyword: body.focusKeyword,
      seoTitle: body.seoTitle,
      seoDescription: body.seoDescription,
      status: body.status,
      domainScope: auth.portal,
      publishedAt: body.publishedAt,
    });

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Blog post not found.' }, { status: 404 });
    }

    revalidateBlogPaths(updated.slug, oldSlug);
    if (updated.status === 'published') {
      import('@/src/lib/instant-indexing')
        .then(({ notifySearchEnginesBlogPost }) =>
          notifySearchEnginesBlogPost(updated.slug, auth.portal === 'adult')
        )
        .catch(() => {});
    }

    logAdminAction(
      ADMIN_EMAIL || 'admin',
      'BLOG_POST_UPDATE',
      'blog',
      updated.id,
      { slug: updated.slug, status: updated.status, domainScope: auth.portal, wordCount: updated.wordCount, seoScore: updated.seoScore },
      req
    );

    const liveOrigin = auth.portal === 'adult' ? 'https://adult.grouplinks.app' : 'https://grouplinks.app';
    return NextResponse.json({
      success: true,
      message:
        updated.status === 'published'
          ? `Updated & live at ${liveOrigin}/blog/${updated.slug}`
          : `Saved changes to "${updated.title}"`,
      post: updated,
    });
  } catch (err: any) {
    const status =
      err?.message?.includes('already exists') || err?.message?.includes('cannot be empty') ? 400 : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update blog post.' },
      { status }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    let id = req.nextUrl.searchParams.get('id') || '';
    if (!id) {
      try {
        const body = await req.json();
        id = String(body.id || '').trim();
      } catch {}
    }

    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing blog post id.' }, { status: 400 });
    }

    const existing = await getBlogPostById(id);
    if (!existing || (existing.domainScope || 'main') !== auth.portal) {
      return NextResponse.json({ success: false, error: 'Blog post not found in this portal.' }, { status: 404 });
    }

    const deleted = await deleteBlogPost(id);
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Blog post not found.' }, { status: 404 });
    }

    revalidateBlogPaths(deleted.slug);

    logAdminAction(
      ADMIN_EMAIL || 'admin',
      'BLOG_POST_DELETE',
      'blog',
      deleted.id,
      { slug: deleted.slug, title: deleted.title },
      req
    );

    return NextResponse.json({
      success: true,
      message: `Deleted article "${deleted.title}".`,
      deletedId: deleted.id,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete blog post.' },
      { status: 500 }
    );
  }
}
