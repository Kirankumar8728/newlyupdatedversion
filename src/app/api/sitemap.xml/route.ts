import { generateAutomatedSitemapResponse } from '@/src/lib/sitemap-generator';

export const dynamic = 'force-dynamic';

/**
 * GET /api/sitemap.xml
 *
 * Automated XML sitemap generator indexing all dynamic community pages,
 * categories, tags, and published blog articles.
 */
export async function GET() {
  return generateAutomatedSitemapResponse();
}
