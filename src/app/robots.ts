import { MetadataRoute } from 'next';
import { getSiteUrl } from '@/src/lib/rank';
import { isAdultSubdomainRequest } from '@/src/lib/subdomain';

export const dynamic = 'force-dynamic';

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
    '/search',
    '/submit-group',
    '/ad',
    '/*?q=',
    '/*?search=',
    '/*?sort=',
    '/*?page=',
    '/*?notice=',
  ];

  const allowedPublicAssets = [
    '/',
    '/ads.txt',
    '/feed.xml',
    '/rss.xml',
    '/indexnow-key.txt',
    '/api/og',
    '/api/cdn/',
    '/api/avatar/',
    '/api/sitemap',
    '/api/sitemap.xml',
  ];

  return {
    rules: [
      {
        userAgent: ['Mediapartners-Google', 'AdsBot-Google', 'AdsBot-Google-Mobile'],
        allow: allowedPublicAssets,
        disallow: ['/admin', '/kiran8728', '/api/', '/internal'],
      },
      {
        userAgent: '*',
        allow: allowedPublicAssets,
        disallow: disallowedPaths,
      },
      {
        userAgent: [
          'Googlebot',
          'Googlebot-Image',
          'Googlebot-News',
          'Bingbot',
          'Yandex',
          'DuckDuckBot',
          'Applebot',
          'facebookexternalhit',
          'Twitterbot',
          'WhatsApp',
          'TelegramBot',
          'Discordbot',
        ],
        allow: allowedPublicAssets,
        disallow: disallowedPaths,
      },
    ],
    sitemap: [
      `${baseUrl}/sitemap.xml`,
      `${baseUrl}/api/sitemap`,
    ],
    host: baseUrl,
  };
}


