import { NextResponse, type NextRequest } from 'next/server';

/**
 * Global Edge Security & Subdomain Routing Middleware
 * - Enforces CSRF / Same-Origin protections on mutative requests.
 * - Manages subdomain isolation for adult.grouplinks.app:
 *   1. Rewrites root requests on adult.grouplinks.app to /adult-groups.
 *   2. Redirects adult paths from grouplinks.app to adult.grouplinks.app.
 * - Applies strict security response headers across all routes.
 */

const CSRF_EXEMPT_PATHS = [
  '/api/cashfree/webhook',
  '/api/cron/',
  '/api/ping',
];

const ADULT_PATHS = [
  '/adult-groups',
  '/categories/adult',
  '/category/adult',
];

const SENSITIVE_PATH_PATTERN = /(?:^|\/)\.(?:env|git|data|htaccess|htpasswd|ds_store)(?:$|\/|\.)|^\/(?:data|scripts|lib|\.data|\.git)(?:\/|$)|^\/(?:package(?:-lock)?\.json|bun\.lock|tsconfig\.json|next\.config\.js|mysql-schema\.sql|firebase-applet-config\.json|metadata\.json)$/i;

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  let decodedPath = pathname;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {}

  if (SENSITIVE_PATH_PATTERN.test(pathname) || SENSITIVE_PATH_PATTERN.test(decodedPath) || decodedPath.includes('/.env')) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-store',
      },
    });
  }

  const method = req.method.toUpperCase();

  const hostHeader = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    req.nextUrl.host
  ).toLowerCase().split(',')[0].trim();

  const refererHeader = req.headers.get('referer') || '';
  const hasAdultReferer = (() => {
    if (!refererHeader) return false;
    try {
      const refUrl = new URL(refererHeader);
      const refHost = refUrl.host.toLowerCase();
      return (
        refHost.startsWith('adult.') ||
        refHost.includes('adult.grouplinks.app') ||
        refUrl.searchParams.get('subdomain') === 'adult'
      );
    } catch {
      return false;
    }
  })();

  // Detect adult subdomain via Host header, explicit header, referer, or explicit query param for testing
  const isAdultSubdomain =
    req.headers.get('x-adult-subdomain') === 'true' ||
    hostHeader.startsWith('adult.') ||
    hostHeader.includes('adult.grouplinks.app') ||
    req.nextUrl.searchParams.get('subdomain') === 'adult' ||
    hasAdultReferer;

  const requestHeaders = new Headers(req.headers);
  if (isAdultSubdomain) {
    requestHeaders.set('x-adult-subdomain', 'true');
  }

  const isApiRoute = pathname.startsWith('/api/');

  // 0. Dedicated CDN Subdomain Routing (cdn.grouplinks.app -> /api/cdn/[...path])
  const isCdnSubdomain =
    hostHeader.startsWith('cdn.') || hostHeader.includes('cdn.grouplinks.app');

  if (isCdnSubdomain && !isApiRoute && (method === 'GET' || method === 'HEAD')) {
    if (pathname === '/' || pathname === '') {
      return new NextResponse('GroupLinks CDN (cdn.grouplinks.app) Active', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }
    const cdnUrl = req.nextUrl.clone();
    cdnUrl.pathname = `/api/cdn${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
    const cdnRes = NextResponse.rewrite(cdnUrl, {
      request: {
        headers: requestHeaders,
      },
    });
    cdnRes.headers.set('X-Content-Type-Options', 'nosniff');
    cdnRes.headers.set('Access-Control-Allow-Origin', '*');
    return cdnRes;
  }

  // 1. Subdomain Isolation Logic (never rewrite API routes to HTML pages)
  if (isAdultSubdomain) {
    // Root `/` on adult.grouplinks.app serves adult group listings directly
    if (!isApiRoute && pathname === '/') {
      const url = req.nextUrl.clone();
      url.pathname = '/adult-groups';
      const rewriteRes = NextResponse.rewrite(url, {
        request: {
          headers: requestHeaders,
        },
      });
      rewriteRes.headers.set('X-Content-Type-Options', 'nosniff');
      rewriteRes.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      rewriteRes.headers.set('X-Adult-Subdomain', 'true');
      return rewriteRes;
    }
  } else if (!isApiRoute) {
    // Main domain (grouplinks.app): redirect direct adult visits to adult.grouplinks.app
    const isAdultPath = ADULT_PATHS.some(p => pathname.startsWith(p));
    if (isAdultPath) {
      const targetHost = 'adult.grouplinks.app';
      if (!hostHeader.includes('localhost') && !hostHeader.includes('127.0.0.1') && !hostHeader.endsWith('.run.app')) {
        const destPath = pathname === '/adult-groups' ? '/' : pathname;
        return NextResponse.redirect(`https://${targetHost}${destPath}${search}`, 301);
      }
    }
  }

  // 2. CSRF Protection for state-mutating requests
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
    const isExempt = CSRF_EXEMPT_PATHS.some(path => pathname.startsWith(path));

    if (!isExempt) {
      const secFetchSite = req.headers.get('sec-fetch-site');
      if (secFetchSite && secFetchSite === 'cross-site') {
        return NextResponse.json(
          { success: false, error: 'Forbidden: Cross-site request blocked by CSRF policy.' },
          { status: 403 }
        );
      }

      const origin = req.headers.get('origin');
      const referer = req.headers.get('referer');
      const source = origin || referer;

      if (source) {
        try {
          const sourceHost = new URL(source).host.toLowerCase();
          const sourceHostname = sourceHost.split(':')[0];
          const targetHostname = hostHeader.split(':')[0];

          const isTrustedAppDomain = (h: string) =>
            h === 'grouplinks.app' || h.endsWith('.grouplinks.app');
          const isInternalProxyHost = (h: string) =>
            h === 'localhost' ||
            h === '127.0.0.1' ||
            h === '0.0.0.0' ||
            h === '::1' ||
            h.startsWith('10.') ||
            h.startsWith('192.168.') ||
            /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(h) ||
            h.endsWith('.hostingersite.com');

          const isLocalhost = sourceHost.includes('localhost') && hostHeader.includes('localhost');
          const isRunApp = sourceHost.endsWith('.run.app') && hostHeader.endsWith('.run.app');
          const isSubdomainMatch =
            isTrustedAppDomain(sourceHostname) &&
            (isTrustedAppDomain(targetHostname) || isInternalProxyHost(targetHostname));
          const isHostMatch = sourceHost === hostHeader || sourceHostname === targetHostname;

          if (!isHostMatch && !isLocalhost && !isRunApp && !isSubdomainMatch) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: Request origin does not match target host.' },
              { status: 403 }
            );
          }
        } catch {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Malformed request origin.' },
            { status: 403 }
          );
        }
      }
    }
  }

  // 3. Set strict security response headers and subdomain signal
  const res = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isAdultSubdomain) {
    res.headers.set('X-Adult-Subdomain', 'true');
  }

  return res;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sitemap.*\\.xml|robots\\.txt).*)',
  ],
};

