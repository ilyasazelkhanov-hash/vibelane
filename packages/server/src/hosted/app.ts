// The team server (mode 3): one address for the whole team (PUBLIC_URL/mcp). A person adds it in their app, signs in once
// with a personal invite code, and from then on every request is checked against the access list.
// Each person works in a private folder; the tools never leave it.
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { Readable } from 'node:stream';
import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  oauthMetadataResponse,
  type AuthInfo,
} from '@modelcontextprotocol/server';
import { createServer } from '../server.js';
import { VERSION } from '../version.js';
import { createAuthServer, TokenError, type AuthServerOptions } from './oauth.js';
import { htmlResponse, infoPage, langOf } from './pages.js';
import { audit, mutate, personRoot } from './store.js';

/** Checks PUBLIC_URL: an https origin without a path (http only for localhost). */
export function publicUrl(raw: string | undefined = process.env.PUBLIC_URL): string {
  const example = 'PUBLIC_URL=https://team.example.com';
  if (!raw)
    throw new Error(
      `PUBLIC_URL не задан: укажите публичный https-адрес сервера, например ${example} / PUBLIC_URL is not set, e.g. ${example}`,
    );
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(
      `PUBLIC_URL «${raw}» не похож на адрес: нужно ${example} / PUBLIC_URL is not an address.`,
    );
  }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local))
    throw new Error(
      `PUBLIC_URL должен начинаться с https:// (приложения не подключаются по http). Сейчас: ${raw} / PUBLIC_URL must start with https://`,
    );
  if (u.pathname !== '/' || u.search || u.hash)
    throw new Error(
      `PUBLIC_URL — только адрес, без пути: ${u.origin} / PUBLIC_URL must have no path: ${u.origin}`,
    );
  return u.origin;
}

/** A fixed-window counter per key. */
class Limiter {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(
    private max: number,
    private windowMs: number,
  ) {}
  /** Counts one hit; false when the key is over the limit. */
  hit(key: string): boolean {
    const t = Date.now();
    let e = this.hits.get(key);
    if (!e || e.until < t) {
      if (this.hits.size > 20_000) this.hits.clear();
      e = { n: 0, until: t + this.windowMs };
      this.hits.set(key, e);
    }
    return ++e.n <= this.max;
  }
}

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const tooMany = (msg = 'Too many requests. Try again later.') =>
  new Response(JSON.stringify({ error: 'slow_down', error_description: msg }), {
    status: 429,
    headers: { 'content-type': 'application/json', 'retry-after': '60' },
  });
const jsonRpcError = (status: number, message: string) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export interface TeamAppOptions extends Partial<Omit<AuthServerOptions, 'issuer' | 'resource'>> {
  base: string;
}

/** The web-standard face of the team server: (request, client address) → response. */
export function createTeamApp(o: TeamAppOptions) {
  const base = o.base;
  const resource = `${base}/mcp`;
  const auth = createAuthServer({ ...o, issuer: base, resource });
  const prm = getOAuthProtectedResourceMetadataUrl(new URL(resource));
  const metaOpts = {
    oauthMetadata: auth.metadata,
    resourceServerUrl: new URL(resource),
    scopesSupported: ['mcp'],
    resourceName: 'vibelane',
  };
  const allowedOrigins = new Set([
    base,
    ...(process.env.VIBELANE_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ]);
  const signInLimit = new Limiter(num(process.env.VIBELANE_SIGNIN_TRIES, 10), 15 * 60e3);
  const registerLimit = new Limiter(60, 60 * 60e3);
  const tokenLimit = new Limiter(3000, 15 * 60e3);
  const badTokenLimit = new Limiter(30, 15 * 60e3);
  const perPerson = new Limiter(num(process.env.VIBELANE_REQUESTS_PER_MINUTE, 120), 60e3);
  const mcp = createMcpHandler(
    (ctx) => createServer({ root: personRoot(String(ctx.authInfo?.extra?.personId)) }),
    { onerror: (e) => console.error(`[vibelane] ${e.message}`) },
  );

  async function handle(req: Request, ip: string): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;
    if (path === '/health') return Response.json({ ok: true, version: VERSION });
    if (path.startsWith('/.well-known/')) {
      const r = oauthMetadataResponse(req, metaOpts);
      if (r) return r;
    }
    if (method === 'OPTIONS' && ['/token', '/register', '/revoke'].includes(path))
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'content-type, authorization',
        },
      });
    if (path === '/' && method === 'GET') return htmlResponse(infoPage(langOf(req), resource));
    if (path === '/authorize' && method === 'GET') return auth.authorize(req);
    if (path === '/signin' && method === 'POST')
      return signInLimit.hit(ip)
        ? auth.signIn(req, ip)
        : tooMany('Too many sign-in attempts. Wait 15 minutes.');
    if (path === '/register' && method === 'POST')
      return registerLimit.hit(ip) ? auth.register(req) : tooMany();
    if (path === '/token' && method === 'POST')
      return tokenLimit.hit(ip) ? auth.token(req) : tooMany();
    if (path === '/revoke' && method === 'POST')
      return tokenLimit.hit(ip) ? auth.revoke(req) : tooMany();
    if (path === '/mcp') {
      // A person who opens the address in a browser sees what it is, not a protocol error.
      if (method === 'GET' && /text\/html/.test(req.headers.get('accept') ?? ''))
        return htmlResponse(infoPage(langOf(req), resource));
      // Apps call from their servers and send no Origin. A web page from another site is refused.
      const origin = req.headers.get('origin');
      if (origin && !allowedOrigins.has(origin)) return jsonRpcError(403, 'Origin not allowed');
      const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
      let info: AuthInfo;
      try {
        if (!m) throw new TokenError('Sign in to use this server', true);
        info = await auth.verifyAccessToken(m[1]!);
      } catch (e) {
        // Only made-up tokens are counted and slowed down: an expired one is an ordinary 401.
        if (!(e instanceof TokenError && e.genuine) && !badTokenLimit.hit(ip)) {
          if (Math.random() < 0.05) audit('auth_blocked', { ip });
          return tooMany();
        }
        return bearerAuthChallengeResponse(e, {
          requiredScopes: ['mcp'],
          resourceMetadataUrl: prm,
        });
      }
      if (!perPerson.hit(String(info.extra?.personId)))
        return tooMany('Too many requests. Slow down.');
      return mcp.fetch(req, { authInfo: info });
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  }
  return { handle, resource, close: () => mcp.close() };
}

function toRequest(req: IncomingMessage, base: string): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) for (const x of v) headers.append(k, x);
    else headers.set(k, v);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(new URL(req.url ?? '/', base), {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
    duplex: 'half',
  } as RequestInit);
}

async function send(res: ServerResponse, r: Response): Promise<void> {
  const headers: Record<string, string | string[]> = {};
  r.headers.forEach((v, k) => {
    if (k !== 'set-cookie') headers[k] = v;
  });
  const cookies = r.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(r.status, headers);
  if (!r.body) return void res.end();
  const reader = r.body.getReader();
  res.on('close', () => void reader.cancel().catch(() => undefined));
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } finally {
    res.end();
  }
}

/** Behind a proxy (VIBELANE_TRUST_PROXY=1) the visitor's address is the last X-Forwarded-For entry. */
function clientIp(req: IncomingMessage): string {
  const hops = num(process.env.VIBELANE_TRUST_PROXY, 0);
  if (hops > 0) {
    const xff = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (xff.length >= hops) return xff[xff.length - hops]!;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export async function startTeamServer(
  o: { port?: number; host?: string; base?: string } & Partial<TeamAppOptions> = {},
) {
  const base = o.base ?? publicUrl();
  mutate(() => undefined); // create the list now, and find out at once if the data folder cannot be written
  const app = createTeamApp({ ...o, base });
  const port = o.port ?? num(process.env.PORT, 8787);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error(`Порт «${port}» не подходит: нужно число от 1 до 65535. / Bad port: ${port}`);
  // Behind a proxy on the same machine only the proxy should reach the port. In Docker the image sets HOST=0.0.0.0.
  const host =
    o.host ??
    process.env.HOST ??
    (num(process.env.VIBELANE_TRUST_PROXY, 0) > 0 ? '127.0.0.1' : '0.0.0.0');
  const server = createHttpServer((req, res) => {
    app
      .handle(toRequest(req, base), clientIp(req))
      .then((r) => send(res, r))
      .catch((e: unknown) => {
        console.error(`[vibelane] ${e instanceof Error ? e.message : String(e)}`);
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'server_error' }));
      });
  });
  server.headersTimeout = 65_000;
  await new Promise<void>((ok, fail) => {
    server.once('error', (e: NodeJS.ErrnoException) =>
      fail(
        e.code === 'EADDRINUSE'
          ? new Error(
              `Порт ${port} занят: остановите другую программу или задайте PORT. / Port ${port} is in use.`,
            )
          : e,
      ),
    );
    server.listen(port, host, () => ok());
  });
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  server.on('close', () => void app.close());
  return { server, base, host, port: actualPort, mcpUrl: app.resource };
}
