import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getPool, queryRows, executeDml } from '@/src/lib/db';
import { BlogDomainScope, BlogPost, BlogPostInput, BlogPostStatus } from '@/src/types/blog';
import {
  analyzeBlogSeo,
  extractFirstParagraphText,
  normalizeBlogSlug,
  sanitizeBlogHtml,
} from '@/src/lib/blog-seo';
import { getStarterBlogPostInputs } from '@/src/lib/blog-seed';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

function normalizeDomainScope(scope?: string | null): BlogDomainScope {
  return scope === 'adult' ? 'adult' : 'main';
}

const DATA_DIR = path.join(process.cwd(), '.data');
const BLOG_JSON_PATH = path.join(DATA_DIR, 'blog-posts.json');

let tableInitialized = false;

async function ensureBlogTable(): Promise<boolean> {
  const pool = getPool();
  if (!pool) return false;
  if (tableInitialized) return true;

  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS blog_posts (
        id VARCHAR(64) PRIMARY KEY,
        title VARCHAR(300) NOT NULL,
        slug VARCHAR(180) NOT NULL UNIQUE,
        excerpt TEXT,
        content LONGTEXT NOT NULL,
        cover_image TEXT,
        cover_image_alt VARCHAR(300),
        category VARCHAR(120) DEFAULT 'Guides',
        tags_json TEXT,
        author_name VARCHAR(150) DEFAULT 'Group Links Editorial',
        focus_keyword VARCHAR(180),
        seo_title VARCHAR(300),
        seo_description TEXT,
        status VARCHAR(32) DEFAULT 'draft',
        domain_scope VARCHAR(16) NOT NULL DEFAULT 'main',
        word_count INT DEFAULT 0,
        reading_time_minutes INT DEFAULT 1,
        seo_score INT DEFAULT 0,
        published_at VARCHAR(64) NULL,
        created_at VARCHAR(64) NOT NULL,
        updated_at VARCHAR(64) NOT NULL,
        INDEX idx_blog_status_published (status, published_at),
        INDEX idx_blog_category (category),
        INDEX idx_blog_domain_scope (domain_scope)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    try {
      await pool.execute(
        "ALTER TABLE blog_posts ADD COLUMN domain_scope VARCHAR(16) NOT NULL DEFAULT 'main'"
      );
    } catch {
      // Column already exists
    }
    tableInitialized = true;
    return true;
  } catch (err) {
    console.warn('[Blog DAL] Failed to initialize MySQL blog_posts table, falling back to JSON:', err);
    return false;
  }
}

function readBlogJson(): BlogPost[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(BLOG_JSON_PATH)) {
      return [];
    }
    const raw = fs.readFileSync(BLOG_JSON_PATH, 'utf-8');
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[Blog DAL] Error reading blog JSON store:', err);
    return [];
  }
}

function writeBlogJson(posts: BlogPost[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(BLOG_JSON_PATH, JSON.stringify(posts, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Blog DAL] Error writing blog JSON store:', err);
  }
}

function mapRowToBlogPost(row: any): BlogPost {
  let tags: string[] = [];
  if (Array.isArray(row.tags)) {
    tags = row.tags;
  } else if (typeof row.tags_json === 'string' && row.tags_json.trim()) {
    try {
      const parsed = JSON.parse(row.tags_json);
      if (Array.isArray(parsed)) tags = parsed.map(String);
    } catch {}
  }

  return {
    id: String(row.id),
    title: String(row.title || ''),
    slug: String(row.slug || ''),
    excerpt: String(row.excerpt || ''),
    content: String(row.content || ''),
    coverImage: String(row.cover_image ?? row.coverImage ?? ''),
    coverImageAlt: String(row.cover_image_alt ?? row.coverImageAlt ?? ''),
    category: String(row.category || 'Guides'),
    tags,
    authorName: String(row.author_name ?? row.authorName ?? 'Group Links Editorial'),
    focusKeyword: String(row.focus_keyword ?? row.focusKeyword ?? ''),
    seoTitle: String(row.seo_title ?? row.seoTitle ?? ''),
    seoDescription: String(row.seo_description ?? row.seoDescription ?? ''),
    status: (row.status as BlogPostStatus) || 'draft',
    domainScope: normalizeDomainScope(row.domain_scope ?? row.domainScope),
    wordCount: Number(row.word_count ?? row.wordCount ?? 0),
    readingTimeMinutes: Number(row.reading_time_minutes ?? row.readingTimeMinutes ?? 1),
    seoScore: Number(row.seo_score ?? row.seoScore ?? 0),
    publishedAt: row.published_at ?? row.publishedAt ?? null,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? new Date().toISOString()),
  };
}

function sortPostsDescending(posts: BlogPost[]): BlogPost[] {
  return [...posts].sort((a, b) => {
    const aTime = new Date(a.publishedAt || a.updatedAt || a.createdAt).getTime();
    const bTime = new Date(b.publishedAt || b.updatedAt || b.createdAt).getTime();
    return bTime - aTime;
  });
}

let starterBootstrapped = false;

async function ensureStarterPostsPresent(): Promise<void> {
  if (starterBootstrapped) return;
  starterBootstrapped = true;

  const starterInputs = getStarterBlogPostInputs();
  if (starterInputs.length === 0) return;

  const useMysql = await ensureBlogTable();
  const jsonExists = fs.existsSync(BLOG_JSON_PATH);
  const existingJson = jsonExists ? readBlogJson() : [];

  if (useMysql) {
    const rows = await queryRows<any>('SELECT id FROM blog_posts LIMIT 1');
    if (rows.length === 0) {
      if (existingJson.length > 0) {
        await upsertBlogPostsBatch(existingJson, { mode: 'skip' });
      } else if (!jsonExists) {
        await upsertBlogPostsBatch(starterInputs, { mode: 'skip' });
      }
    }
    return;
  }

  if (!jsonExists) {
    await upsertBlogPostsBatch(starterInputs, { mode: 'skip' });
  }
}

export async function listBlogPosts(options?: {
  status?: BlogPostStatus | 'all';
  search?: string;
  category?: string;
  limit?: number;
  domainScope?: BlogDomainScope | 'all';
}): Promise<BlogPost[]> {
  await ensureStarterPostsPresent();
  const useMysql = await ensureBlogTable();
  let posts: BlogPost[] = [];

  if (useMysql) {
    const rows = await queryRows<any>('SELECT * FROM blog_posts ORDER BY COALESCE(published_at, updated_at, created_at) DESC');
    posts = rows.map(mapRowToBlogPost);
  } else {
    posts = sortPostsDescending(readBlogJson().map(mapRowToBlogPost));
  }

  let effectiveScope: BlogDomainScope | 'all';
  if (options?.domainScope) {
    effectiveScope = options.domainScope;
  } else {
    const isAdultSub = await isAdultSubdomainRequest();
    effectiveScope = isAdultSub ? 'adult' : 'main';
  }

  if (effectiveScope !== 'all') {
    posts = posts.filter((p) => normalizeDomainScope(p.domainScope) === effectiveScope);
  }

  if (options?.status && options.status !== 'all') {
    posts = posts.filter((p) => p.status === options.status);
  }

  if (options?.category && options.category !== 'all') {
    const catLower = options.category.toLowerCase();
    posts = posts.filter((p) => p.category.toLowerCase() === catLower);
  }

  if (options?.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    posts = posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.focusKeyword.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  if (options?.limit && options.limit > 0) {
    posts = posts.slice(0, options.limit);
  }

  return posts;
}

export async function getPublishedBlogPosts(options?: {
  category?: string;
  search?: string;
  limit?: number;
  domainScope?: BlogDomainScope;
}): Promise<BlogPost[]> {
  return listBlogPosts({
    status: 'published',
    category: options?.category,
    search: options?.search,
    limit: options?.limit,
    domainScope: options?.domainScope,
  });
}

export async function getBlogPostBySlug(
  slug: string,
  includeUnpublished: boolean = false,
  domainScope?: BlogDomainScope | 'all'
): Promise<BlogPost | null> {
  await ensureStarterPostsPresent();
  const cleanSlug = normalizeBlogSlug(slug);
  if (!cleanSlug) return null;

  let targetScope: BlogDomainScope | 'all';
  if (domainScope) {
    targetScope = domainScope;
  } else if (includeUnpublished) {
    targetScope = 'all';
  } else {
    const isAdultSub = await isAdultSubdomainRequest();
    targetScope = isAdultSub ? 'adult' : 'main';
  }

  const useMysql = await ensureBlogTable();
  let found: BlogPost | null = null;
  if (useMysql) {
    const rows = await queryRows<any>('SELECT * FROM blog_posts WHERE slug = ? LIMIT 1', [cleanSlug]);
    if (rows.length > 0) found = mapRowToBlogPost(rows[0]);
  } else {
    const posts = readBlogJson().map(mapRowToBlogPost);
    found = posts.find((p) => p.slug === cleanSlug) || null;
  }

  if (!found) return null;
  if (!includeUnpublished && found.status !== 'published') return null;
  if (targetScope !== 'all' && normalizeDomainScope(found.domainScope) !== targetScope) {
    return null;
  }
  return found;
}

export async function getBlogPostById(id: string): Promise<BlogPost | null> {
  const cleanId = (id || '').trim();
  if (!cleanId) return null;

  const useMysql = await ensureBlogTable();
  if (useMysql) {
    const rows = await queryRows<any>('SELECT * FROM blog_posts WHERE id = ? LIMIT 1', [cleanId]);
    return rows.length > 0 ? mapRowToBlogPost(rows[0]) : null;
  }

  const posts = readBlogJson().map(mapRowToBlogPost);
  return posts.find((p) => p.id === cleanId) || null;
}

async function isSlugTakenByOther(slug: string, ignoreId?: string): Promise<boolean> {
  const useMysql = await ensureBlogTable();
  if (useMysql) {
    const rows = await queryRows<any>('SELECT id FROM blog_posts WHERE slug = ? LIMIT 1', [slug]);
    if (rows.length === 0) return false;
    return String(rows[0].id) !== String(ignoreId || '');
  }

  const posts = readBlogJson();
  const match = posts.find((p) => p.slug === slug);
  if (!match) return false;
  return match.id !== ignoreId;
}

export async function createBlogPost(input: BlogPostInput): Promise<BlogPost> {
  const title = (input.title || '').trim();
  if (!title) {
    throw new Error('Post title is required.');
  }

  let slug = normalizeBlogSlug(input.slug || title);
  if (!slug) {
    slug = `post-${Date.now().toString(36)}`;
  }

  if (await isSlugTakenByOther(slug)) {
    throw new Error(`Custom URL "/blog/${slug}" already exists. Choose a unique URL slug.`);
  }

  const sanitizedContent = sanitizeBlogHtml(input.content || '');
  const excerpt = (input.excerpt || '').trim() || extractFirstParagraphText(sanitizedContent).slice(0, 180);
  const seoTitle = (input.seoTitle || '').trim();
  const seoDescription = (input.seoDescription || '').trim();
  const coverImage = (input.coverImage || '').trim();
  const coverImageAlt = (input.coverImageAlt || '').trim();
  const focusKeyword = (input.focusKeyword || '').trim();

  const analysis = analyzeBlogSeo({
    title,
    slug,
    excerpt,
    content: sanitizedContent,
    coverImage,
    coverImageAlt,
    focusKeyword,
    seoTitle,
    seoDescription,
  });

  const now = new Date().toISOString();
  const status: BlogPostStatus = input.status || 'draft';
  const publishedAt = status === 'published' ? input.publishedAt || now : input.publishedAt || null;

  const post: BlogPost = {
    id: `blog_${crypto.randomBytes(8).toString('hex')}`,
    title,
    slug,
    excerpt,
    content: sanitizedContent,
    coverImage,
    coverImageAlt,
    category: (input.category || 'Guides').trim() || 'Guides',
    tags: Array.isArray(input.tags)
      ? input.tags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    authorName: (input.authorName || 'Group Links Editorial').trim() || 'Group Links Editorial',
    focusKeyword,
    seoTitle,
    seoDescription,
    status,
    domainScope: normalizeDomainScope(input.domainScope),
    wordCount: analysis.wordCount,
    readingTimeMinutes: analysis.readingTimeMinutes,
    seoScore: analysis.score,
    publishedAt,
    createdAt: now,
    updatedAt: now,
  };

  const useMysql = await ensureBlogTable();
  if (useMysql) {
    await executeDml(
      `INSERT INTO blog_posts (
        id, title, slug, excerpt, content, cover_image, cover_image_alt,
        category, tags_json, author_name, focus_keyword, seo_title, seo_description,
        status, domain_scope, word_count, reading_time_minutes, seo_score, published_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        post.id,
        post.title,
        post.slug,
        post.excerpt,
        post.content,
        post.coverImage,
        post.coverImageAlt,
        post.category,
        JSON.stringify(post.tags),
        post.authorName,
        post.focusKeyword,
        post.seoTitle,
        post.seoDescription,
        post.status,
        post.domainScope || 'main',
        post.wordCount,
        post.readingTimeMinutes,
        post.seoScore,
        post.publishedAt,
        post.createdAt,
        post.updatedAt,
      ]
    );
  }

  // Always keep JSON mirror synced for zero-config fallback
  const existing = readBlogJson().filter((p) => p.id !== post.id);
  writeBlogJson(sortPostsDescending([post, ...existing]));

  return post;
}

export async function updateBlogPost(id: string, updates: Partial<BlogPostInput>): Promise<BlogPost | null> {
  const existing = await getBlogPostById(id);
  if (!existing) return null;

  const nextTitle = updates.title !== undefined ? updates.title.trim() : existing.title;
  if (!nextTitle) {
    throw new Error('Post title cannot be empty.');
  }

  const nextSlug =
    updates.slug !== undefined
      ? normalizeBlogSlug(updates.slug)
      : existing.slug;

  if (!nextSlug) {
    throw new Error('Custom URL slug cannot be empty.');
  }

  if (await isSlugTakenByOther(nextSlug, existing.id)) {
    throw new Error(`Custom URL "/blog/${nextSlug}" already exists. Choose a different URL slug.`);
  }

  const nextContent =
    updates.content !== undefined ? sanitizeBlogHtml(updates.content) : existing.content;
  const nextExcerpt =
    updates.excerpt !== undefined
      ? updates.excerpt.trim()
      : existing.excerpt || extractFirstParagraphText(nextContent).slice(0, 180);
  const nextCoverImage = updates.coverImage !== undefined ? updates.coverImage.trim() : existing.coverImage;
  const nextCoverImageAlt =
    updates.coverImageAlt !== undefined ? updates.coverImageAlt.trim() : existing.coverImageAlt;
  const nextFocusKeyword =
    updates.focusKeyword !== undefined ? updates.focusKeyword.trim() : existing.focusKeyword;
  const nextSeoTitle = updates.seoTitle !== undefined ? updates.seoTitle.trim() : existing.seoTitle;
  const nextSeoDescription =
    updates.seoDescription !== undefined ? updates.seoDescription.trim() : existing.seoDescription;
  const nextStatus: BlogPostStatus = updates.status || existing.status;

  const now = new Date().toISOString();
  let nextPublishedAt = existing.publishedAt;
  if (updates.publishedAt !== undefined) {
    nextPublishedAt = updates.publishedAt;
  } else if (nextStatus === 'published' && !nextPublishedAt) {
    nextPublishedAt = now;
  }

  const analysis = analyzeBlogSeo({
    title: nextTitle,
    slug: nextSlug,
    excerpt: nextExcerpt,
    content: nextContent,
    coverImage: nextCoverImage,
    coverImageAlt: nextCoverImageAlt,
    focusKeyword: nextFocusKeyword,
    seoTitle: nextSeoTitle,
    seoDescription: nextSeoDescription,
  });

  const updated: BlogPost = {
    ...existing,
    title: nextTitle,
    slug: nextSlug,
    excerpt: nextExcerpt,
    content: nextContent,
    coverImage: nextCoverImage,
    coverImageAlt: nextCoverImageAlt,
    category: updates.category !== undefined ? updates.category.trim() || 'Guides' : existing.category,
    tags:
      updates.tags !== undefined
        ? updates.tags.map((t) => String(t).trim()).filter(Boolean)
        : existing.tags,
    authorName:
      updates.authorName !== undefined
        ? updates.authorName.trim() || 'Group Links Editorial'
        : existing.authorName,
    focusKeyword: nextFocusKeyword,
    seoTitle: nextSeoTitle,
    seoDescription: nextSeoDescription,
    status: nextStatus,
    domainScope:
      updates.domainScope !== undefined
        ? normalizeDomainScope(updates.domainScope)
        : normalizeDomainScope(existing.domainScope),
    wordCount: analysis.wordCount,
    readingTimeMinutes: analysis.readingTimeMinutes,
    seoScore: analysis.score,
    publishedAt: nextPublishedAt,
    updatedAt: now,
  };

  const useMysql = await ensureBlogTable();
  if (useMysql) {
    await executeDml(
      `UPDATE blog_posts SET
        title = ?, slug = ?, excerpt = ?, content = ?, cover_image = ?, cover_image_alt = ?,
        category = ?, tags_json = ?, author_name = ?, focus_keyword = ?, seo_title = ?, seo_description = ?,
        status = ?, domain_scope = ?, word_count = ?, reading_time_minutes = ?, seo_score = ?, published_at = ?, updated_at = ?
      WHERE id = ?`,
      [
        updated.title,
        updated.slug,
        updated.excerpt,
        updated.content,
        updated.coverImage,
        updated.coverImageAlt,
        updated.category,
        JSON.stringify(updated.tags),
        updated.authorName,
        updated.focusKeyword,
        updated.seoTitle,
        updated.seoDescription,
        updated.status,
        updated.domainScope || 'main',
        updated.wordCount,
        updated.readingTimeMinutes,
        updated.seoScore,
        updated.publishedAt,
        updated.updatedAt,
        updated.id,
      ]
    );
  }

  const existingList = readBlogJson().filter((p) => p.id !== updated.id);
  writeBlogJson(sortPostsDescending([updated, ...existingList]));

  return updated;
}

export async function deleteBlogPost(id: string): Promise<BlogPost | null> {
  const existing = await getBlogPostById(id);
  if (!existing) return null;

  const useMysql = await ensureBlogTable();
  if (useMysql) {
    await executeDml('DELETE FROM blog_posts WHERE id = ?', [existing.id]);
  }

  const remaining = readBlogJson().filter((p) => p.id !== existing.id);
  writeBlogJson(remaining);

  return existing;
}

export type BlogRestoreMode = 'skip' | 'overwrite';

export interface BlogBatchUpsertResult {
  created: number;
  updated: number;
  skipped: number;
  posts: BlogPost[];
  errors: { title: string; error: string }[];
}

export async function upsertBlogPostsBatch(
  items: Array<BlogPostInput & { id?: string; createdAt?: string; updatedAt?: string }>,
  options: { mode?: BlogRestoreMode } = {}
): Promise<BlogBatchUpsertResult> {
  const mode: BlogRestoreMode = options.mode || 'skip';
  const result: BlogBatchUpsertResult = {
    created: 0,
    updated: 0,
    skipped: 0,
    posts: [],
    errors: [],
  };

  for (const rawItem of items) {
    const cleanTitle = (rawItem.title || '').trim();
    if (!cleanTitle) {
      result.errors.push({ title: '(Untitled)', error: 'Post title is required.' });
      continue;
    }

    const candidateSlug = normalizeBlogSlug(rawItem.slug || cleanTitle) || `post-${Date.now().toString(36)}`;

    try {
      const targetScope = normalizeDomainScope(rawItem.domainScope);
      let existing: BlogPost | null = null;
      if (rawItem.id) {
        const byId = await getBlogPostById(rawItem.id);
        if (byId && normalizeDomainScope(byId.domainScope) === targetScope) {
          existing = byId;
        }
      }
      if (!existing) {
        const bySlug = await getBlogPostBySlug(candidateSlug, true, 'all');
        if (bySlug) {
          if (normalizeDomainScope(bySlug.domainScope) === targetScope) {
            existing = bySlug;
          } else {
            result.errors.push({
              title: cleanTitle,
              error: `Slug "/blog/${candidateSlug}" already belongs to the other domain (${bySlug.domainScope || 'main'}). Use a unique slug.`,
            });
            continue;
          }
        }
      }

      if (existing) {
        if (mode === 'skip') {
          result.skipped += 1;
          result.posts.push(existing);
          continue;
        }
        const updated = await updateBlogPost(existing.id, {
          ...rawItem,
          slug: candidateSlug,
          domainScope: targetScope,
        });
        if (updated) {
          result.updated += 1;
          result.posts.push(updated);
        }
        continue;
      }

      const created = await createBlogPost({
        ...rawItem,
        slug: candidateSlug,
      });
      result.created += 1;
      result.posts.push(created);
    } catch (err: any) {
      result.errors.push({
        title: cleanTitle,
        error: err?.message || 'Failed to import post.',
      });
    }
  }

  return result;
}

export async function restoreStarterBlogPosts(
  mode: BlogRestoreMode = 'skip'
): Promise<BlogBatchUpsertResult> {
  const starterInputs = getStarterBlogPostInputs();
  return upsertBlogPostsBatch(starterInputs, { mode });
}
