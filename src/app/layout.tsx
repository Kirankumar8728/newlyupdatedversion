import React, { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { getSiteUrl, generateWebSiteJsonLd, generateOrganizationJsonLd } from '@/src/lib/rank';
import { getCustomScriptsServer } from '@/src/lib/server-scripts-persistence';
import AppProviders from '@/src/components/AppProviders';
import { CookieConsentBanner } from '@/src/components/CookieConsentBanner';
import { GlobalSearchProvider } from '@/src/components/GlobalSearchProvider';
import { VisitorRefTracker } from '@/src/components/VisitorRefTracker';

function getSanitizedGaId(customId?: string): string | null {
  const candidate = (
    process.env.NEXT_PUBLIC_GA_ID ||
    process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID ||
    process.env.GA_MEASUREMENT_ID ||
    process.env.GOOGLE_ANALYTICS_ID ||
    customId ||
    ''
  ).trim();

  if (!candidate) return null;

  // Sanitize: allow only valid alphanumeric and hyphens (e.g., G-1234568)
  if (/^[A-Za-z0-9_-]+$/.test(candidate)) {
    return candidate;
  }

  return null;
}

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'WhatsApp, Telegram & Discord Groups | Group Links Directory',
    template: '%s | Group Links',
  },
  description:
    'Discover active WhatsApp groups, Telegram channels, Discord servers and online communities by category, language and region. Browse verified group links and join communities that match your interests.',
  keywords: [
    'WhatsApp groups',
    'Telegram channels',
    'Discord servers',
    'Signal groups',
    'Reddit communities',
    'Facebook groups',
    'Snapchat groups',
    'social discovery',
    'group invite links',
    'verified groups',
  ],
  authors: [{ name: 'Group Links' }],
  creator: 'Group Links',
  publisher: 'Group Links',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'GroupLinks',
  },
  icons: {
    icon: [
      { url: '/grouplinks.app.jpeg', type: 'image/jpeg' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/grouplinks.app.jpeg',
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      { url: '/grouplinks.app.jpeg', type: 'image/jpeg' },
    ],
  },
  alternates: {
    types: {
      'application/rss+xml': [
        {
          url: `${siteUrl}/feed.xml`,
          title: 'Group Links — Latest Active Communities & Guides',
        },
      ],
    },
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    siteName: 'Group Links',
    title: 'WhatsApp, Telegram & Discord Groups | Group Links Directory',
    description:
      'Discover active WhatsApp groups, Telegram channels, Discord servers and online communities by category, language and region.',
    images: [
      {
        url: `${siteUrl}/api/og?type=home`,
        width: 1200,
        height: 630,
        alt: 'Group Links Community Discovery',
        type: 'image/png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'WhatsApp, Telegram & Discord Groups | Group Links Directory',
    description:
      'Discover active WhatsApp groups, Telegram channels, Discord servers and online communities by category, language and region.',
    images: [`${siteUrl}/api/og?type=home`],
  },
};

export const viewport: Viewport = {
  themeColor: '#020617',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const websiteSchema = generateWebSiteJsonLd();
  const orgSchema = generateOrganizationJsonLd();
  const customScripts = getCustomScriptsServer();
  const gaId = getSanitizedGaId(customScripts?.googleAnalyticsId);

  return (
    <html lang="en" suppressHydrationWarning className={`dark scroll-smooth ${plusJakartaSans.variable}`}>
      <head>
        <meta
          name="google-adsense-account"
          content={process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || 'ca-pub-5329614490007911'}
        />
        {customScripts?.googleVerificationCode && (
          <meta name="google-site-verification" content={customScripts.googleVerificationCode} />
        )}
        {customScripts?.bingVerificationCode && (
          <meta name="msvalidate.01" content={customScripts.bingVerificationCode} />
        )}
        <link rel="icon" type="image/jpeg" href="/grouplinks.app.jpeg" />
        <link rel="icon" type="image/png" sizes="192x192" href="/pwa-192x192.png" />
        <link rel="shortcut icon" href="/grouplinks.app.jpeg" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="apple-touch-icon" href="/grouplinks.app.jpeg" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://cdn.grouplinks.app" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://pagead2.googlesyndication.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.discordapp.com" />
        <link rel="dns-prefetch" href="https://googleads.g.doubleclick.net" />
        <link rel="alternate" type="application/rss+xml" title="Group Links — Latest Active Communities &amp; Guides" href={`${siteUrl}/feed.xml`} />
        <link rel="llms-txt" href="/llms.txt" />
      </head>
      <body suppressHydrationWarning className="min-h-screen bg-slate-950 text-slate-100 antialiased font-sans flex flex-col selection:bg-emerald-500 selection:text-white">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgSchema) }}
        />
        <AppProviders>
          <GlobalSearchProvider>
            <Suspense fallback={null}>
              <VisitorRefTracker />
            </Suspense>
            {children}
            <CookieConsentBanner />
          </GlobalSearchProvider>
        </AppProviders>
      </body>
    </html>
  );
}
