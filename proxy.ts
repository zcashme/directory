import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// ── CORS policy (applied to all /api/* routes) ────────────────────────────────
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  // Keys are no longer checked, but older wallets still send these headers.
  'Access-Control-Allow-Headers': 'Content-Type, X-API-Key, Authorization',
  'Access-Control-Max-Age': '86400',
};

// Single source of truth for all subdomain-routed apps.
// To add a new app, add one entry here — everything else derives from it.
const apps: Record<string, { path: string; aliases?: string[] }> = {
  swap:    { path: '/swap-app', aliases: ['swaps'] },
  blog:    { path: '/blog-app' },
};

// Subdomain (including aliases) → internal path
const subdomainMap = new Map<string, string>();
// Alias subdomain → canonical subdomain
const aliasToCanonicalMap = new Map<string, string>();
for (const [sub, cfg] of Object.entries(apps)) {
  subdomainMap.set(sub, cfg.path);
  for (const alias of cfg.aliases ?? []) {
    subdomainMap.set(alias, cfg.path);
    aliasToCanonicalMap.set(alias, sub);
  }
}

// Internal paths that should 404 when accessed without a subdomain
const blockedPaths = Object.values(apps).map(a => a.path);

export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const pathname = url.pathname;

  const forwardedHost = request.headers.get('x-forwarded-host');
  const directHost = request.headers.get('host');
  const hostname = (forwardedHost ?? directHost ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  // Extract subdomain (handle both localhost and production domains)
  const parts = hostname.split('.');
  let subdomain: string | null = null;

  // For localhost: swap.localhost:3000 → parts = ["swap", "localhost:3000"]
  // For production: swap.zcash.me → parts = ["swap", "zcash", "me"]
  if (parts.length >= 2) {
    const isLocalhost = parts[parts.length - 1].includes('localhost');
    const isProduction = parts.length >= 3;

    if (isLocalhost || isProduction) {
      subdomain = parts[0];
    }
  }

  // Retired leaderboard and status hosts no longer serve an application.
  if (subdomain === "leaders" || subdomain === "leader" || subdomain === "status") {
    return new NextResponse(null, { status: 404 });
  }

  // ── CORS for API routes ────────────────────────────────────────────────────
  if (pathname.startsWith('/api/')) {
    if (request.method === 'OPTIONS') {
      return new NextResponse(null, { status: 204, headers: corsHeaders });
    }
    const response = NextResponse.next();
    for (const [key, value] of Object.entries(corsHeaders)) {
      response.headers.set(key, value);
    }
    return response;
  }

  // Redirect alias subdomains to their canonical subdomain.
  // Example: swaps.zcash.me -> swap.zcash.me
  if (subdomain) {
    const canonicalSubdomain = aliasToCanonicalMap.get(subdomain);
    if (canonicalSubdomain && hostname.startsWith(`${subdomain}.`)) {
      const canonicalHost = `${canonicalSubdomain}.${hostname.slice(subdomain.length + 1)}`;
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.host = canonicalHost;
      return NextResponse.redirect(redirectUrl, 308);
    }
  }

  // Block direct access to app-specific routes (subdomain required)
  if (!subdomain && blockedPaths.some(p => pathname.startsWith(p))) {
    return new NextResponse(null, { status: 404 });
  }

  // Rewrite subdomain requests to internal app paths
  const appPath = subdomain ? subdomainMap.get(subdomain) : undefined;
  if (appPath) {
    url.pathname = pathname === '/' ? appPath : pathname.startsWith(appPath) ? pathname : `${appPath}${pathname}`;
    return NextResponse.rewrite(url);
  }

  // Continue to the requested page
  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files (images, etc.)
     * - api routes (they should remain path-based)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
