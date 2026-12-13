import { NextResponse, type NextRequest } from 'next/server';
import { hasSitePassword } from '@/lib/sitePassword';

/**
 * Optional password wall. Set SITE_PASSWORD (e.g. in Vercel's environment
 * variables) and every page asks for it; leave it unset and the site is open,
 * as it is on the home NAS.
 */
export function proxy(request: NextRequest) {
  const password = process.env.SITE_PASSWORD;
  if (!password || hasSitePassword(request.headers.get('authorization'), password)) {
    return NextResponse.next();
  }
  return new NextResponse('Password required.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="16-Bit Mahjong", charset="UTF-8"' },
  });
}

export const config = {
  // Build output and icons carry nothing private; everything else, API routes included, is behind the wall.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png).*)'],
};
