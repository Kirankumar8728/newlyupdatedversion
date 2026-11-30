import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAdmin, logAdminAction, ADMIN_EMAIL } from '@/src/lib/admin-auth';
import {
  listBlogPosts,
  getBlogPostById,
  upsertBlogPostsBatch,
  restoreStarterBlogPosts,
  BlogRestoreMode,
} from '@/src/lib/blog-dal';
import {
  buildBlogExportBundle,
  formatBlogPostAsHtmlTxt,
  parseBlogBackupBundle,
  parseHtmlTxtBlogPost,
} from '@/src/lib/blog-io';
import { BlogPostInput, BlogPostStatus } from '@/src/types/blog';

export const dynamic = 'force-dynamic';

function revalidateAllBlogPaths(slugs: string[] = []) {
  try {
    revalidatePath('/blog');
    for (const s of slugs) {
      if (s) revalidatePath(`/blog/${s}`);
    }
    revalidatePath('/sitemap.xml');
    revalidatePath('/sitemap-static.xml');
  } catch {}
}

export async function GET(req: NextRequest) {
  try {
    const auth = requireAdmin(req);
    if (!auth.authorized) {
      return auth.response!;
    }

    const format = (req.nextUrl.searchParams.get('format') || 'json').toLowerCase();
    const id = (req.nextUrl.searchParams.get('id') || '').trim();
    const statusParam = (req.nextUrl.searchParams.get('status') || 'all') as BlogPostStatus | 'all';

    if (format === 'txt' && id) {
      const post = await getBlogPostById(id);
      if (!post || (post.domainScope || 'main') !== auth.portal) {
        return NextResponse.json({ success: false, error: 'Blog post not found in this portal.' }, { status: 404 });
      }
      const txtBody = formatBlogPostAsHtmlTxt(post);
      const safeName = `${post.slug || 'blog-post'}.txt`;
      return new NextResponse(txtBody, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const posts = await listBlogPosts({ status: statusParam, domainScope: auth.portal });
    const bundle = buildBlogExportBundle(posts);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename =
      auth.portal === 'adult'
        ? `adult-grouplinks-blog-backup-${dateStamp}.json`
        : `grouplinks-blog-backup-${dateStamp}.json`;

    logAdminAction(
      ADMIN_EMAIL || 'admin',
      'BLOG_EXPORT',
      'blog',
      undefined,
      { format, count: posts.length, status: statusParam, domainScope: auth.portal },
      req
    );

    return new NextResponse(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to export blog posts.' },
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
    const action = String(body.action || '').trim();
    const mode: BlogRestoreMode = body.mode === 'overwrite' ? 'overwrite' : 'skip';

    if (action === 'restore_starter') {
      if (auth.portal === 'adult') {
        return NextResponse.json(
          {
            success: false,
            error: 'Starter general articles belong to grouplinks.app only. Use JSON Backup or .txt/.html import to publish adult.grouplinks.app blog posts.',
          },
          { status: 400 }
        );
      }
      const result = await restoreStarterBlogPosts(mode);
      revalidateAllBlogPaths(result.posts.map((p) => p.slug));

      logAdminAction(
        ADMIN_EMAIL || 'admin',
        'BLOG_RESTORE_STARTER',
        'blog',
        undefined,
        { mode, created: result.created, updated: result.updated, skipped: result.skipped },
        req
      );

      return NextResponse.json({
        success: true,
        message: `Starter blog restore complete: ${result.created} added, ${result.updated} updated, ${result.skipped} already present.`,
        ...result,
      });
    }

    if (action === 'restore_json') {
      let items: Array<BlogPostInput & { id?: string; createdAt?: string; updatedAt?: string }> = [];
      if (typeof body.rawJson === 'string') {
        items = parseBlogBackupBundle(body.rawJson);
      } else if (Array.isArray(body.posts)) {
        items = parseBlogBackupBundle(JSON.stringify({ posts: body.posts }));
      } else {
        return NextResponse.json(
          { success: false, error: 'Missing JSON backup payload.' },
          { status: 400 }
        );
      }

      if (items.length === 0) {
        return NextResponse.json(
          { success: false, error: 'No valid blog posts found in the backup file.' },
          { status: 400 }
        );
      }

      const scopedItems = items.map((item) => ({ ...item, domainScope: auth.portal }));
      const result = await upsertBlogPostsBatch(scopedItems, { mode });
      revalidateAllBlogPaths(result.posts.map((p) => p.slug));

      logAdminAction(
        ADMIN_EMAIL || 'admin',
        'BLOG_RESTORE_JSON',
        'blog',
        undefined,
        { mode, total: items.length, created: result.created, updated: result.updated, skipped: result.skipped },
        req
      );

      return NextResponse.json({
        success: true,
        message: `Backup restored: ${result.created} added, ${result.updated} updated, ${result.skipped} skipped.`,
        ...result,
      });
    }

    if (action === 'import_txt_batch') {
      const targetStatus: BlogPostStatus = body.status === 'draft' ? 'draft' : 'published';
      const files: Array<{ filename?: string; content: string; category?: string; slug?: string }> =
        Array.isArray(body.files) ? body.files : [];

      if (files.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Provide at least one .txt or .html post to import.' },
          { status: 400 }
        );
      }

      const inputs: BlogPostInput[] = files
        .filter((f) => f && typeof f.content === 'string' && f.content.trim())
        .map((f) => {
          const parsed = parseHtmlTxtBlogPost(f.content, f.filename);
          return {
            title: parsed.title,
            slug: f.slug ? f.slug : parsed.slug,
            excerpt: parsed.excerpt,
            content: parsed.content,
            coverImage: '',
            coverImageAlt: '',
            category: f.category || parsed.category,
            tags: parsed.tags,
            authorName: 'Group Links Editorial',
            focusKeyword: parsed.focusKeyword,
            seoTitle: parsed.seoTitle,
            seoDescription: parsed.seoDescription,
            status: targetStatus,
            domainScope: auth.portal,
            publishedAt: targetStatus === 'published' ? new Date().toISOString() : null,
          };
        });

      const result = await upsertBlogPostsBatch(inputs, { mode });
      revalidateAllBlogPaths(result.posts.map((p) => p.slug));

      logAdminAction(
        ADMIN_EMAIL || 'admin',
        'BLOG_IMPORT_TXT_BATCH',
        'blog',
        undefined,
        {
          mode,
          status: targetStatus,
          files: files.length,
          created: result.created,
          updated: result.updated,
          skipped: result.skipped,
        },
        req
      );

      return NextResponse.json({
        success: true,
        message: `Imported ${result.created} new, updated ${result.updated}, skipped ${result.skipped} post(s).`,
        ...result,
      });
    }

    return NextResponse.json({ success: false, error: 'Unknown blog transfer action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Blog import/restore failed.' },
      { status: 500 }
    );
  }
}
