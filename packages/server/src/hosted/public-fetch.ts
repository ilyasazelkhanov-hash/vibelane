// Outbound GET for URLs that come from outside (OAuth client metadata documents).
// Refuses private, loopback and link-local addresses, pins the connection to the address it checked
// (so DNS cannot change between the check and the connection), refuses redirects and caps size and time.
import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../net.js';

export interface PublicGetResult {
  status: number;
  body: string;
}
export type PublicGet = (url: string) => Promise<PublicGetResult>;

export function makePublicGet({ maxBytes = 64 * 1024, timeoutMs = 8000 } = {}): PublicGet {
  return async (raw) => {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) throw new Error('https only');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = isIP(host)
      ? [{ address: host, family: isIP(host) }]
      : await lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address)))
      throw new Error(`${host} is not a public internet address`);
    const addr = addrs[0]!;
    return await new Promise<PublicGetResult>((resolveGet, reject) => {
      const req = get(
        u,
        {
          headers: { 'user-agent': 'vibelane-mcp', accept: 'application/json' },
          lookup: (_h, o, cb) =>
            (o as { all?: boolean })?.all
              ? (cb as (e: null, a: { address: string; family: number }[]) => void)(null, [addr])
              : (cb as (e: null, a: string, f: number) => void)(null, addr.address, addr.family),
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (c: Buffer) => {
            size += c.length;
            if (size > maxBytes) req.destroy(new Error('response too large'));
            else chunks.push(c);
          });
          res.on('end', () =>
            resolveGet({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
    });
  };
}
