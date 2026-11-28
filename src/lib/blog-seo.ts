import { BlogSeoAnalysis, BlogSeoCheck } from '@/src/types/blog';

export const BLOG_CATEGORIES = [
  'Guides',
  'WhatsApp Tips',
  'Telegram Growth',
  'Discord Communities',
  'Community Safety',
  'Platform Updates',
  'Social Discovery',
] as const;

/**
 * Normalizes any custom URL or title into a clean, lowercase, SEO-friendly slug.
 */
export function normalizeBlogSlug(input: string): string {
  const cleaned = (input || '')
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?blog\/?/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);

  return cleaned || '';
}

/**
 * Extracts clean plain text from rich HTML or Markdown blog content.
 */
export function extractPlainTextFromBlogContent(htmlOrText: string): string {
  if (!htmlOrText || typeof htmlOrText !== 'string') return '';

  return htmlOrText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|blockquote|figure|figcaption|tr|section|article)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[#*_`>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countBlogWords(htmlOrText: string): number {
  const plain = extractPlainTextFromBlogContent(htmlOrText);
  if (!plain) return 0;
  const tokens = plain.split(/\s+/).filter(Boolean);
  return tokens.length;
}

export function countBlogCharacters(htmlOrText: string): number {
  return extractPlainTextFromBlogContent(htmlOrText).length;
}

export function estimateBlogReadingTime(wordCount: number): number {
  if (!wordCount || wordCount <= 0) return 1;
  return Math.max(1, Math.ceil(wordCount / 200));
}

/**
 * Counts structured paragraphs (<p> blocks or double-newline text blocks).
 */
export function countBlogParagraphs(htmlOrText: string): number {
  if (!htmlOrText || typeof htmlOrText !== 'string') return 0;
  const pMatches = htmlOrText.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi);
  if (pMatches && pMatches.length > 0) {
    return pMatches.filter(p => extractPlainTextFromBlogContent(p).length > 0).length;
  }
  const blocks = htmlOrText
    .split(/\n{2,}/)
    .map(b => extractPlainTextFromBlogContent(b))
    .filter(Boolean);
  return blocks.length;
}

/**
 * Extracts the first non-empty paragraph text for SEO intro & excerpt fallback.
 */
export function extractFirstParagraphText(htmlOrText: string): string {
  if (!htmlOrText || typeof htmlOrText !== 'string') return '';
  const pMatch = htmlOrText.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  if (pMatch && pMatch[1]) {
    const clean = extractPlainTextFromBlogContent(pMatch[1]);
    if (clean) return clean;
  }
  const plain = extractPlainTextFromBlogContent(htmlOrText);
  return plain.slice(0, 240);
}

/**
 * Sanitizes blog HTML to strip unsafe scripts/event handlers while keeping
 * rich editorial formatting (headings, paragraphs, lists, images, figures, quotes, links).
 */
export function sanitizeBlogHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim();
}

/**
 * Runs a deterministic, real-time SEO & content quality audit on any blog post draft.
 */
export function analyzeBlogSeo(input: {
  title?: string;
  slug?: string;
  excerpt?: string;
  content?: string;
  coverImage?: string;
  coverImageAlt?: string;
  focusKeyword?: string;
  seoTitle?: string;
  seoDescription?: string;
}): BlogSeoAnalysis {
  const title = (input.title || '').trim();
  const effectiveSeoTitle = (input.seoTitle || title).trim();
  const slug = normalizeBlogSlug(input.slug || title);
  const excerpt = (input.excerpt || '').trim();
  const content = input.content || '';
  const effectiveMetaDesc = (input.seoDescription || excerpt || extractFirstParagraphText(content)).trim();
  const coverImage = (input.coverImage || '').trim();
  const coverImageAlt = (input.coverImageAlt || '').trim();
  const focusKeyword = (input.focusKeyword || '').trim().toLowerCase();

  const plainText = extractPlainTextFromBlogContent(content);
  const fullPlainText = `${title} ${plainText}`.trim();
  const wordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;
  const charCount = plainText.length;
  const paragraphCount = countBlogParagraphs(content);
  const readingTimeMinutes = estimateBlogReadingTime(wordCount);

  const headingMatches = content.match(/<h[2-4]\b[^>]*>[\s\S]*?<\/h[2-4]>/gi) || [];
  const headingCount = headingMatches.length;

  const inlineImages = Array.from(content.matchAll(/<img\b([^>]*)>/gi));
  const imageCount = inlineImages.length + (coverImage ? 1 : 0);

  const linkMatches = content.match(/<a\b[^>]*href\s*=\s*["'][^"']+["'][^>]*>/gi) || [];
  const linkCount = linkMatches.length;

  const checks: BlogSeoCheck[] = [];

  // 1. Post H1 Title (12 pts)
  let titlePoints = 0;
  let titleStatus: BlogSeoCheck['status'] = 'fail';
  let titleTip = 'Add a clear headline between 35 and 65 characters.';
  if (title.length >= 35 && title.length <= 65) {
    titlePoints = 12;
    titleStatus = 'pass';
    titleTip = `Optimal post headline length (${title.length} chars).`;
  } else if (title.length >= 15 && title.length < 35) {
    titlePoints = 7;
    titleStatus = 'warn';
    titleTip = `Headline is ${title.length} chars; expand toward 35-65 chars for stronger CTR.`;
  } else if (title.length > 65) {
    titlePoints = 8;
    titleStatus = 'warn';
    titleTip = `Headline is ${title.length} chars; consider keeping it under 65 chars.`;
  }
  checks.push({
    id: 'post-title',
    category: 'title',
    label: 'Article Headline (H1)',
    status: titleStatus,
    points: titlePoints,
    maxPoints: 12,
    tip: titleTip,
  });

  // 2. SEO Meta Title (8 pts)
  let seoTitlePoints = 0;
  let seoTitleStatus: BlogSeoCheck['status'] = 'fail';
  let seoTitleTip = 'Set a search engine title between 30 and 60 characters.';
  if (effectiveSeoTitle.length >= 30 && effectiveSeoTitle.length <= 60) {
    seoTitlePoints = 8;
    seoTitleStatus = 'pass';
    seoTitleTip = `Search title is ${effectiveSeoTitle.length} chars (fits Google SERP cleanly).`;
  } else if (effectiveSeoTitle.length >= 15) {
    seoTitlePoints = 4;
    seoTitleStatus = 'warn';
    seoTitleTip = `Search title is ${effectiveSeoTitle.length} chars; aim for 30-60 chars to prevent truncation.`;
  }
  checks.push({
    id: 'seo-title',
    category: 'title',
    label: 'SEO Search Title',
    status: seoTitleStatus,
    points: seoTitlePoints,
    maxPoints: 8,
    tip: seoTitleTip,
  });

  // 3. Custom URL Slug (10 pts)
  let slugPoints = 0;
  let slugStatus: BlogSeoCheck['status'] = 'fail';
  let slugTip = 'Choose a clean lowercase custom URL slug under /blog/.';
  if (slug.length >= 3 && slug.length <= 65 && /^[a-z0-9-]+$/.test(slug)) {
    slugPoints = 10;
    slugStatus = 'pass';
    slugTip = `Clean URL: grouplinks.app/blog/${slug}`;
  } else if (slug.length > 65) {
    slugPoints = 6;
    slugStatus = 'warn';
    slugTip = `URL slug is ${slug.length} chars; shorter slugs (<=65 chars) perform better in search.`;
  }
  checks.push({
    id: 'custom-url',
    category: 'url',
    label: 'Custom URL Slug',
    status: slugStatus,
    points: slugPoints,
    maxPoints: 10,
    tip: slugTip,
  });

  // 4. Meta Description & Intro Excerpt (12 pts)
  let metaPoints = 0;
  let metaStatus: BlogSeoCheck['status'] = 'fail';
  let metaTip = 'Write a compelling summary paragraph or meta description (110-160 chars).';
  if (effectiveMetaDesc.length >= 110 && effectiveMetaDesc.length <= 160) {
    metaPoints = 12;
    metaStatus = 'pass';
    metaTip = `Meta description length is ${effectiveMetaDesc.length} chars (ideal Google snippet).`;
  } else if (effectiveMetaDesc.length >= 60 && effectiveMetaDesc.length < 110) {
    metaPoints = 7;
    metaStatus = 'warn';
    metaTip = `Meta description is ${effectiveMetaDesc.length} chars; aim for 110-160 chars.`;
  } else if (effectiveMetaDesc.length > 160) {
    metaPoints = 8;
    metaStatus = 'warn';
    metaTip = `Meta description is ${effectiveMetaDesc.length} chars; keep under 160 chars to avoid SERP cutoff.`;
  }
  checks.push({
    id: 'meta-description',
    category: 'meta',
    label: 'Meta Description & Excerpt',
    status: metaStatus,
    points: metaPoints,
    maxPoints: 12,
    tip: metaTip,
  });

  // 5. Article Depth / Word Count (18 pts)
  let wordPoints = 0;
  let wordStatus: BlogSeoCheck['status'] = 'fail';
  let wordTip = 'Write at least 300 words (600+ words recommended for ranking).';
  if (wordCount >= 600) {
    wordPoints = 18;
    wordStatus = 'pass';
    wordTip = `Strong depth: ${wordCount} words written (${readingTimeMinutes} min read).`;
  } else if (wordCount >= 300) {
    wordPoints = 13;
    wordStatus = 'warn';
    wordTip = `${wordCount} words written; reaching 600+ words improves organic rankings.`;
  } else if (wordCount >= 120) {
    wordPoints = 6;
    wordStatus = 'warn';
    wordTip = `${wordCount} words written so far; expand to 300-600+ words.`;
  }
  checks.push({
    id: 'word-count',
    category: 'content',
    label: 'Article Word Count',
    status: wordStatus,
    points: wordPoints,
    maxPoints: 18,
    tip: wordTip,
  });

  // 6. Subheadings & Paragraphs Structure (10 pts)
  let structPoints = 0;
  let structStatus: BlogSeoCheck['status'] = 'fail';
  let structTip = 'Organize content with H2/H3 subheadings and at least 2 paragraphs.';
  if (headingCount >= 1 && paragraphCount >= 2) {
    structPoints = 10;
    structStatus = 'pass';
    structTip = `${headingCount} subheading(s) and ${paragraphCount} paragraphs improve scannability.`;
  } else if (paragraphCount >= 2 || headingCount >= 1) {
    structPoints = 5;
    structStatus = 'warn';
    structTip =
      headingCount === 0
        ? 'Add at least one H2 or H3 subheading to structure your paragraphs.'
        : 'Break text into at least 2 readable paragraphs.';
  }
  checks.push({
    id: 'structure',
    category: 'content',
    label: 'Paragraphs & Subheadings',
    status: structStatus,
    points: structPoints,
    maxPoints: 10,
    tip: structTip,
  });

  // 7. Focus Keyword Placement (14 pts)
  let kwPoints = 0;
  let kwStatus: BlogSeoCheck['status'] = 'fail';
  let kwTip = 'Set a Focus Keyword and include it in your title, custom URL, intro paragraph, and body.';
  if (focusKeyword) {
    const inTitle = title.toLowerCase().includes(focusKeyword) || effectiveSeoTitle.toLowerCase().includes(focusKeyword);
    const inSlug = slug.replace(/-/g, ' ').includes(focusKeyword) || slug.includes(focusKeyword.replace(/\s+/g, '-'));
    const inMeta = effectiveMetaDesc.toLowerCase().includes(focusKeyword);
    const inBody = plainText.toLowerCase().includes(focusKeyword);

    const hits = [inTitle, inSlug, inMeta, inBody].filter(Boolean).length;
    if (hits === 4) {
      kwPoints = 14;
      kwStatus = 'pass';
      kwTip = `Focus keyword "${input.focusKeyword}" appears in title, URL, meta description, and body.`;
    } else if (hits >= 2) {
      kwPoints = Math.round((hits / 4) * 14);
      kwStatus = 'warn';
      const missing = [
        !inTitle && 'title',
        !inSlug && 'custom URL',
        !inMeta && 'meta description',
        !inBody && 'article body',
      ].filter(Boolean);
      kwTip = `Include "${input.focusKeyword}" in: ${missing.join(', ')}.`;
    } else if (hits === 1) {
      kwPoints = 4;
      kwStatus = 'warn';
      kwTip = `Keyword "${input.focusKeyword}" appears only once; place it in title, slug, meta, and body.`;
    } else {
      kwTip = `Keyword "${input.focusKeyword}" was not found in your post yet.`;
    }
  } else if (fullPlainText.length > 0) {
    kwStatus = 'warn';
    kwPoints = 0;
    kwTip = 'Enter a Focus Keyword in the SEO panel to score keyword optimization.';
  }
  checks.push({
    id: 'focus-keyword',
    category: 'keyword',
    label: 'Focus Keyword Placement',
    status: kwStatus,
    points: kwPoints,
    maxPoints: 14,
    tip: kwTip,
  });

  // 8. Images & Alt Text (10 pts)
  let imgPoints = 0;
  let imgStatus: BlogSeoCheck['status'] = 'fail';
  let imgTip = 'Add a cover image or inline content image with descriptive alt text.';
  const inlineWithAlt = inlineImages.filter((m) => /\balt\s*=\s*["'][^"']+["']/i.test(m[1] || '')).length;
  const hasAnyImage = Boolean(coverImage) || inlineImages.length > 0;
  const hasDescriptiveAlt = (coverImage && coverImageAlt.length >= 3) || inlineWithAlt > 0;

  if (hasAnyImage && hasDescriptiveAlt) {
    imgPoints = 10;
    imgStatus = 'pass';
    imgTip = `${imageCount} image(s) included with alt text for accessibility & image search.`;
  } else if (hasAnyImage) {
    imgPoints = 6;
    imgStatus = 'warn';
    imgTip = 'Image added — add descriptive Alt Text so search engines understand the visual.';
  }
  checks.push({
    id: 'images-alt',
    category: 'media',
    label: 'Images & Alt Text',
    status: imgStatus,
    points: imgPoints,
    maxPoints: 10,
    tip: imgTip,
  });

  // 9. Helpful Links (6 pts)
  let linkPoints = 0;
  let linkStatus: BlogSeoCheck['status'] = 'warn';
  let linkTip = 'Add at least 1 internal or reference link inside the article body.';
  if (linkCount >= 1) {
    linkPoints = 6;
    linkStatus = 'pass';
    linkTip = `${linkCount} link(s) added to connect readers with groups or references.`;
  }
  checks.push({
    id: 'links',
    category: 'links',
    label: 'Internal & Reference Links',
    status: linkStatus,
    points: linkPoints,
    maxPoints: 6,
    tip: linkTip,
  });

  const score = Math.min(
    100,
    Math.max(0, checks.reduce((acc, c) => acc + c.points, 0))
  );

  let grade: BlogSeoAnalysis['grade'] = 'Poor';
  if (score >= 80) grade = 'Excellent';
  else if (score >= 60) grade = 'Good';
  else if (score >= 35) grade = 'Needs Work';

  return {
    score,
    grade,
    wordCount,
    charCount,
    paragraphCount,
    headingCount,
    imageCount,
    linkCount,
    readingTimeMinutes,
    checks,
  };
}
