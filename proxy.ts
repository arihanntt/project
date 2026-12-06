import { createServerClient } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';

function buildSecurityHeaders(nonce: string, request: NextRequest): Record<string, string> {
  const isDev = process.env.NODE_ENV === 'development';
  const isHttps = request.nextUrl.protocol === 'https:';

  let supabaseOrigin = '';
  let supabaseWs = '';
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const u = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
      supabaseOrigin = u.origin;
      supabaseWs = u.origin.replace(/^https?:/, u.protocol === 'https:' ? 'wss:' : 'ws:');
    } catch {
      // ignore invalid/placeholder URL
    }
  }

  const connectSrc = ["'self'", supabaseOrigin, supabaseWs].filter(Boolean).join(' ');

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' blob: data:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    isHttps ? 'upgrade-insecure-requests' : '',
  ]
    .filter(Boolean)
    .join('; ');

  const headers: Record<string, string> = {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  };

  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload';
  }

  return headers;
}

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const secHeaders = buildSecurityHeaders(nonce, request);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', secHeaders['Content-Security-Policy']);

  let response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (url && anonKey && /^https?:\/\/[^<>\s]+$/.test(url)) {
    try {
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = NextResponse.next({
              request: { headers: requestHeaders },
            });
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      });

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user && request.nextUrl.pathname.startsWith('/security')) {
        const loginUrl = request.nextUrl.clone();
        loginUrl.pathname = '/auth/login';
        loginUrl.searchParams.set('next', request.nextUrl.pathname);
        const redirectResp = NextResponse.redirect(loginUrl);
        for (const [k, v] of Object.entries(secHeaders)) {
          redirectResp.headers.set(k, v);
        }
        return redirectResp;
      }
    } catch {
      // Allow offline / unconfigured local-only mode to render without crashing
    }
  }

  for (const [k, v] of Object.entries(secHeaders)) {
    response.headers.set(k, v);
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
