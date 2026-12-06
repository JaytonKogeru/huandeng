import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

export type CompanionProxy = { browserOrigin: string; credential: string };
export const companionProxyHeader = 'x-huandeng-companion-proxy';
const forwarding = [
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-real-ip',
];
const digest = (s: string) => createHash('sha256').update(s).digest();
export function createCompanionBoundary(proxy: CompanionProxy) {
  const url = new URL(proxy.browserOrigin);
  if (
    url.protocol !== 'https:' ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    ![url.origin, url.origin + '/'].includes(proxy.browserOrigin)
  )
    throw new Error('Use an exact canonical HTTPS browser origin, without a path.');
  if (!/^[A-Za-z0-9_-]{43}$/.test(proxy.credential))
    throw new Error('Companion proxy credential must be a 32-byte base64url secret.');
  const expected = digest(proxy.credential);
  return {
    browserOrigin: url.origin,
    accept(method: string | undefined, headers: IncomingHttpHeaders) {
      const secret = headers[companionProxyHeader];
      if (
        headers.host !== url.host ||
        forwarding.some((name) => headers[name] !== undefined) ||
        typeof secret !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(secret) ||
        !timingSafeEqual(digest(secret), expected)
      )
        return false;
      return (headers.origin === undefined && method !== 'POST') || headers.origin === url.origin;
    },
  };
}
