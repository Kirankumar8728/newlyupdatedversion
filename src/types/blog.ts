export type BlogPostStatus = 'draft' | 'published' | 'archived';
export type BlogDomainScope = 'main' | 'adult';

export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImage: string;
  coverImageAlt: string;
  category: string;
  tags: string[];
  authorName: string;
  focusKeyword: string;
  seoTitle: string;
  seoDescription: string;
  status: BlogPostStatus;
  domainScope?: BlogDomainScope;
  wordCount: number;
  readingTimeMinutes: number;
  seoScore: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BlogPostInput {
  title: string;
  slug?: string;
  excerpt?: string;
  content: string;
  coverImage?: string;
  coverImageAlt?: string;
  category?: string;
  tags?: string[];
  authorName?: string;
  focusKeyword?: string;
  seoTitle?: string;
  seoDescription?: string;
  status?: BlogPostStatus;
  domainScope?: BlogDomainScope;
  publishedAt?: string | null;
}

export type BlogSeoCheckStatus = 'pass' | 'warn' | 'fail';

export interface BlogSeoCheck {
  id: string;
  category: 'title' | 'url' | 'meta' | 'content' | 'keyword' | 'media' | 'links';
  label: string;
  status: BlogSeoCheckStatus;
  points: number;
  maxPoints: number;
  tip: string;
}

export interface BlogSeoAnalysis {
  score: number;
  grade: 'Excellent' | 'Good' | 'Needs Work' | 'Poor';
  wordCount: number;
  charCount: number;
  paragraphCount: number;
  headingCount: number;
  imageCount: number;
  linkCount: number;
  readingTimeMinutes: number;
  checks: BlogSeoCheck[];
}
