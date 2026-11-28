import { BlogPost, BlogPostInput, BlogPostStatus } from '@/src/types/blog';
import {
  BLOG_CATEGORIES,
  analyzeBlogSeo,
  extractFirstParagraphText,
  extractPlainTextFromBlogContent,
  normalizeBlogSlug,
  sanitizeBlogHtml,
} from '@/src/lib/blog-seo';

export interface ParsedTxtBlogPost {
  filename?: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  focusKeyword: string;
  seoTitle: string;
  seoDescription: string;
  wordCount: number;
  seoScore: number;
  warnings: string[];
}

export interface BlogBackupBundle {
  format: 'grouplinks-blog-backup';
  version: 1;
  exportedAt: string;
  count: number;
  posts: BlogPost[];
}

function decodeBasicEntities(input: string): string {
  return (input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

function stripTags(html: string): string {
  return decodeBasicEntities((html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
}

function detectCategoryFromText(title: string, bodyText: string): string {
  const combined = `${title} ${bodyText}`.toLowerCase();
  if (combined.includes('whatsapp')) return 'WhatsApp Tips';
  if (combined.includes('telegram')) return 'Telegram Growth';
  if (combined.includes('discord')) return 'Discord Communities';
  if (
    combined.includes('safety') ||
    combined.includes('scam') ||
    combined.includes('privacy') ||
    combined.includes('rules')
  ) {
    return 'Community Safety';
  }
  if (combined.includes('update') || combined.includes('feature') || combined.includes('release')) {
    return 'Platform Updates';
  }
  if (combined.includes('discover') || combined.includes('directory') || combined.includes('network')) {
    return 'Social Discovery';
  }
  return BLOG_CATEGORIES[0];
}

function deriveFocusKeyword(title: string): string {
  const cleaned = title
    .replace(/^(ultimate|best|top|complete|verified|active|new|202\d)\s+/i, '')
    .replace(/\s+for\s+.*$/i, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 5).join(' ');
  }
  return title.split(/\s+/).slice(0, 4).join(' ').trim();
}

function deriveTags(title: string, category: string): string[] {
  const tags = new Set<string>();
  const lower = title.toLowerCase();
  if (lower.includes('whatsapp')) tags.add('WhatsApp Groups');
  if (lower.includes('telegram')) tags.add('Telegram Channels');
  if (lower.includes('discord')) tags.add('Discord Servers');
  if (lower.includes('free fire')) tags.add('Free Fire');
  if (lower.includes('tournament')) tags.add('Tournaments');
  if (lower.includes('diamond')) tags.add('Gaming');
  if (lower.includes('2026')) tags.add('2026');
  if (tags.size === 0 && category) tags.add(category);
  return Array.from(tags).slice(0, 6);
}

function buildCompactSeoTitle(title: string): string {
  const clean = (title || '').trim();
  if (clean.length <= 60) return clean;
  const truncated = clean.slice(0, 57);
  const lastSpace = truncated.lastIndexOf(' ');
  return lastSpace > 25 ? truncated.slice(0, lastSpace).trim() : truncated.trim();
}

/**
 * Parses HTML-formatted `.txt` / `.html` blog posts like:
 *   <h1>Post Title</h1>
 *   <p><b>Meta Description:</b> Summary...</p>
 *   <p>Article body...</p>
 * Also handles plain-text `.txt` files gracefully.
 */
export function parseHtmlTxtBlogPost(rawInput: string, filename?: string): ParsedTxtBlogPost {
  const raw = (rawInput || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  const warnings: string[] = [];

  const hasHtmlTags = /<(h1|h2|h3|p|ul|ol|div|article|section|blockquote|figure)\b/i.test(raw);
  let workingHtml = raw;

  if (!hasHtmlTags && raw) {
    const lines = raw.split(/\n{2,}/).map((blk) => blk.trim()).filter(Boolean);
    if (lines.length > 0) {
      const firstLine = lines[0].replace(/^#\s*/, '').trim();
      const restBlocks = lines.slice(1).map((b) => `<p>${b.replace(/\n/g, '<br />')}</p>`);
      workingHtml = `<h1>${firstLine}</h1>\n${restBlocks.join('\n')}`;
    }
  }

  // 1. Extract <h1> title and remove it from article body to prevent duplicate H1 on /blog/[slug]
  let title = '';
  const h1Match = workingHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1Match) {
    title = stripTags(h1Match[1]);
    workingHtml = workingHtml.replace(h1Match[0], '').trim();
  } else {
    const htmlTitleMatch = workingHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (htmlTitleMatch) {
      title = stripTags(htmlTitleMatch[1]);
      workingHtml = workingHtml.replace(htmlTitleMatch[0], '').trim();
    }
  }

  if (!title && filename) {
    title = filename
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    warnings.push('No <h1> tag found — derived title from filename.');
  }

  if (!title) {
    const firstPlain = extractPlainTextFromBlogContent(workingHtml).split(/[.!?]/)[0]?.trim() || '';
    title = firstPlain.slice(0, 75) || 'Untitled Blog Post';
    warnings.push('No <h1> tag found — derived title from opening text.');
  }

  // 2. Extract Meta Description (<p><b>Meta Description:</b> ...</p> or <meta name="description" ...>)
  let seoDescription = '';
  const metaParagraphRegex =
    /<p\b[^>]*>\s*(?:<(?:b|strong)\b[^>]*>\s*Meta\s*Description\s*:?\s*<\/(?:b|strong)>|Meta\s*Description\s*:)\s*([\s\S]*?)<\/p>/i;
  const metaPMatch = workingHtml.match(metaParagraphRegex);
  if (metaPMatch) {
    seoDescription = stripTags(metaPMatch[1]).replace(/^:\s*/, '').trim();
    workingHtml = workingHtml.replace(metaPMatch[0], '').trim();
  } else {
    const metaTagMatch =
      workingHtml.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i) ||
      workingHtml.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']description["'][^>]*>/i);
    if (metaTagMatch) {
      seoDescription = decodeBasicEntities(metaTagMatch[1]);
      workingHtml = workingHtml.replace(metaTagMatch[0], '').trim();
    }
  }

  // Remove outer <html>, <head>, <body> wrappers if full HTML document
  workingHtml = workingHtml
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<\/?(?:html|head|body)[^>]*>/gi, '')
    .trim();

  const sanitizedContent = sanitizeBlogHtml(workingHtml);
  const firstParagraph = extractFirstParagraphText(sanitizedContent);
  if (!seoDescription && firstParagraph) {
    seoDescription = firstParagraph.slice(0, 160);
    warnings.push('No Meta Description block found — generated summary from first paragraph.');
  }

  const excerpt = (seoDescription || firstParagraph).slice(0, 180).trim();
  const slug = normalizeBlogSlug(title || filename || `post-${Date.now().toString(36)}`);
  const plainBody = extractPlainTextFromBlogContent(sanitizedContent);
  const category = detectCategoryFromText(title, plainBody);
  const focusKeyword = deriveFocusKeyword(title);
  const seoTitle = buildCompactSeoTitle(title);
  const tags = deriveTags(title, category);

  // Format & quality checks on imported .txt HTML
  if (/\[join link here\]/i.test(sanitizedContent)) {
    warnings.push('Contains "[Join Link Here]" placeholders — update or replace with live invite links when ready.');
  }
  if (!/<img\b/i.test(sanitizedContent)) {
    warnings.push('No inline <img> tags found — you can add a cover image or inline image after import.');
  }
  if (seoDescription.length > 160) {
    warnings.push(`Meta description is ${seoDescription.length} chars (Google truncates past 160 chars).`);
  }

  const seo = analyzeBlogSeo({
    title,
    slug,
    excerpt,
    content: sanitizedContent,
    focusKeyword,
    seoTitle,
    seoDescription,
  });

  return {
    filename,
    title,
    slug,
    excerpt,
    content: sanitizedContent,
    category,
    tags,
    focusKeyword,
    seoTitle,
    seoDescription,
    wordCount: seo.wordCount,
    seoScore: seo.score,
    warnings,
  };
}

/**
 * Formats a BlogPost back into clean HTML `.txt` matching the user's import/export template.
 */
export function formatBlogPostAsHtmlTxt(post: Pick<BlogPost, 'title' | 'seoDescription' | 'excerpt' | 'content'>): string {
  const meta = (post.seoDescription || post.excerpt || '').trim();
  const lines: string[] = [`<h1>${post.title.trim()}</h1>`];
  if (meta) {
    lines.push(`<p><b>Meta Description:</b> ${meta}</p>`);
  }
  lines.push((post.content || '').trim());
  return lines.filter(Boolean).join('\n\n') + '\n';
}

export function buildBlogExportBundle(posts: BlogPost[]): BlogBackupBundle {
  return {
    format: 'grouplinks-blog-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    count: posts.length,
    posts,
  };
}

export function parseBlogBackupBundle(rawJson: string): Array<BlogPostInput & { id?: string; createdAt?: string; updatedAt?: string }> {
  const parsed = JSON.parse(rawJson);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && Array.isArray(parsed.posts)
    ? parsed.posts
    : null;

  if (!list) {
    throw new Error('Invalid backup JSON. Expected a blog backup bundle or array of posts.');
  }

  return list
    .filter((item: any) => item && typeof item === 'object' && typeof item.title === 'string' && item.title.trim())
    .map((item: any) => ({
      id: typeof item.id === 'string' ? item.id : undefined,
      title: String(item.title).trim(),
      slug: typeof item.slug === 'string' ? item.slug : undefined,
      excerpt: typeof item.excerpt === 'string' ? item.excerpt : '',
      content: typeof item.content === 'string' ? item.content : '',
      coverImage: typeof item.coverImage === 'string' ? item.coverImage : '',
      coverImageAlt: typeof item.coverImageAlt === 'string' ? item.coverImageAlt : '',
      category: typeof item.category === 'string' && item.category.trim() ? item.category.trim() : 'Guides',
      tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
      authorName: typeof item.authorName === 'string' && item.authorName.trim() ? item.authorName.trim() : 'Group Links Editorial',
      focusKeyword: typeof item.focusKeyword === 'string' ? item.focusKeyword : '',
      seoTitle: typeof item.seoTitle === 'string' ? item.seoTitle : '',
      seoDescription: typeof item.seoDescription === 'string' ? item.seoDescription : '',
      status: (['draft', 'published', 'archived'].includes(item.status) ? item.status : 'draft') as BlogPostStatus,
      publishedAt: item.publishedAt ?? null,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
    }));
}
