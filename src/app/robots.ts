import { MetadataRoute } from 'next';
import { getSiteUrl } from '@/src/lib/rank';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const isAdultSub = await isAdultSubdomainRequest();
  const baseUrl = isAdultSub
    ? 'https://adult.grouplinks.app'
    : getSiteUrl().replace(/\/+$/, '');

  const disallowedPaths = [
    '/admin',
    '/kiran8728',
    '/api/',
    '/internal',
    '/login',
    '/account',
    '/dashboard',
    '/direct-pay',
    '/join',
    '/rules',
  ];

  return {
    rules: [
      {
        userAgent: ['Mediapartners-Google', 'AdsBot-Google', 'AdsBot-Google-Mobile'],
        allow: ['/', '/ads.txt'],
        disallow: ['/admin', '/kiran8728', '/api/', '/internal'],
      },
      {
        userAgent: '*',
        allow: ['/', '/ads.txt', '/api/sitemap.xml'],
        disallow: disallowedPaths,
      },
      {
        userAgent: [
          'Googlebot',
          'Googlebot-Image',
          'Bingbot',
          'Applebot',
          'GPTBot',
          'ChatGPT-User',
          'Google-Extended',
          'PerplexityBot',
          'ClaudeBot',
          'Anthropic-AI',
          'CCBot',
          'cohere-ai',
          'Bytespider',
        ],
        allow: ['/', '/ads.txt', '/api/sitemap.xml'],
        disallow: disallowedPaths,
      },
    ],
    sitemap: isAdultSub
      ? [
          `${baseUrl}/sitemap.xml`,
          `${baseUrl}/api/sitemap.xml`,
        ]
      : [
          `${baseUrl}/sitemap.xml`,
          `${baseUrl}/api/sitemap.xml`,
          `${baseUrl}/sitemap-index.xml`,
          `${baseUrl}/sitemaps/core/sitemap.xml`,
          `${baseUrl}/sitemaps/categories/sitemap.xml`,
          `${baseUrl}/sitemaps/groups/sitemap/0.xml`,
        ],
    host: baseUrl,
  };
}


