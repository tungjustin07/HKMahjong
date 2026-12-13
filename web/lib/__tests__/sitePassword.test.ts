// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { hasSitePassword } from '../sitePassword';
import { proxy } from '../../proxy';

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
const request = (authorization?: string) =>
  new NextRequest('https://example.test/play', authorization ? { headers: { authorization } } : undefined);

describe('hasSitePassword', () => {
  it('accepts the password under any user name', () => {
    expect(hasSitePassword(basic('', 'pung-pung'), 'pung-pung')).toBe(true);
    expect(hasSitePassword(basic('mei', 'pung-pung'), 'pung-pung')).toBe(true);
  });

  it('turns away a wrong, missing or malformed header', () => {
    expect(hasSitePassword(basic('mei', 'chow'), 'pung-pung')).toBe(false);
    expect(hasSitePassword(null, 'pung-pung')).toBe(false);
    expect(hasSitePassword('Bearer pung-pung', 'pung-pung')).toBe(false);
    expect(hasSitePassword(`Basic ${Buffer.from('no-colon').toString('base64')}`, 'pung-pung')).toBe(false);
  });
});

describe('proxy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('leaves the site open when no password is set', () => {
    vi.stubEnv('SITE_PASSWORD', '');
    expect(proxy(request()).status).toBe(200);
  });

  it('asks for the password, and lets the right one through', () => {
    vi.stubEnv('SITE_PASSWORD', 'pung-pung');
    const denied = proxy(request());
    expect(denied.status).toBe(401);
    expect(denied.headers.get('WWW-Authenticate')).toMatch(/^Basic realm=/);
    expect(proxy(request(basic('', 'chow'))).status).toBe(401);
    expect(proxy(request(basic('', 'pung-pung'))).status).toBe(200);
  });
});
