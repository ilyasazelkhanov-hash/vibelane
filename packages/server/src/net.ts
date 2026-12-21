import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { VibeError } from './errors.js';
import { t } from './i18n.js';

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  headers?: Record<string, string>;
  method?: 'GET' | 'POST';
  body?: string;
}

export interface SafeResponse {
  status: number;
  url: string;
  contentType: string;
  text: string;
  truncated: boolean;
}

export type Fetcher = (url: string, opts?: SafeFetchOptions) => Promise<SafeResponse>;

/** Private, loopback, link-local and other non-public ranges. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    // unique-local, link-local, site-local, multicast, NAT64 and documentation ranges
    if (/^(f[cd]|fe[89a-f]|ff)/.test(v) || v.startsWith('64:ff9b') || v.startsWith('2001:db8'))
      return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPrivateAddress(mapped[1]!);
    return v.startsWith('::ffff:') || v.startsWith('::');
  }
  const p = ip.split('.').map(Number);
  const [a = 0, b = 0] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) ||
    (a === 198 && b === 51 && p[2] === 100) ||
    (a === 203 && b === 0 && p[2] === 113) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

async function assertPublicHttps(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new VibeError('bad_url', t('badUrl', { url: raw }), t('docsNotFoundFix'));
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new VibeError('bad_url', t('badUrl', { url: raw }), t('docsNotFoundFix'));
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new VibeError('bad_url', t('badUrl', { url: raw }), t('docsNotFoundFix'));
  }
  return url;
}

/** True when the person turned off every external service (VIBELANE_OFFLINE=1). */
export function isOffline(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|on|yes)$/i.test(env.VIBELANE_OFFLINE ?? '');
}

export function assertOnline(): void {
  if (isOffline()) throw new VibeError('offline', t('offline'), t('offlineFix'));
}

/**
 * Fetches a public https URL: blocks private networks (checked on every redirect),
 * limits size and time. Response text is untrusted data.
 */
export const safeFetch: Fetcher = async (raw, opts = {}) => {
  const { timeoutMs = 15_000, maxBytes = 512 * 1024, maxRedirects = 3 } = opts;
  assertOnline();
  let current = raw;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertPublicHttps(current);
    const res = await fetch(url, {
      method: opts.method ?? 'GET',
      body: opts.body,
      headers: { 'user-agent': 'vibelane-mcp', ...opts.headers },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, url).toString();
      await res.body?.cancel();
      continue;
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          truncated = true;
          chunks.push(value.slice(0, value.byteLength - (size - maxBytes)));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    return {
      status: res.status,
      url: url.toString(),
      contentType: res.headers.get('content-type') ?? '',
      text: Buffer.concat(chunks).toString('utf8'),
      truncated,
    };
  }
  throw new VibeError('too_many_redirects', t('badUrl', { url: raw }), t('docsNotFoundFix'));
};
