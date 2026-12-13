import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Whether an HTTP Basic `Authorization` header carries the site password.
 * The user name is ignored: friends only need the one password.
 */
export function hasSitePassword(authorization: string | null, password: string): boolean {
  if (!authorization?.startsWith('Basic ')) return false;
  const decoded = Buffer.from(authorization.slice(6), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return false;
  // Equal-length digests keep the compare constant-time whatever was typed.
  return timingSafeEqual(digest(decoded.slice(colon + 1)), digest(password));
}
