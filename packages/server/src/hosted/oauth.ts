// Sign-in for the team server (mode 3): an OAuth 2.1 authorization server with PKCE.
// Apps (Claude, ChatGPT, Codex, Cursor...) add the server by URL and run the standard MCP OAuth flow; on the sign-in page
// the person types a one-time invite code from the owner. No code, no access: the URL alone opens nothing.
// Rules: invite codes are used once; a sign-in page dies after 5 wrong codes; access tokens live one hour;
// refresh tokens rotate on every use, and an old one coming back means it leaked, so the connection is dropped.
// Clients register dynamically (RFC 7591) or by a client ID metadata document (CIMD, the client_id is an https URL).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import { type Lang } from '../i18n.js';
import { errorPage, htmlResponse, langOf, signInPage } from './pages.js';
import { makePublicGet, type PublicGet } from './public-fetch.js';
import {
  audit,
  db,
  iso,
  mutate,
  normCode,
  personActive,
  rand,
  sha,
  type Client,
  type Grant,
} from './store.js';

export interface AuthServerOptions {
  /** Public origin, e.g. https://team.example.com */
  issuer: string;
  /** The MCP endpoint: tokens are issued only for it. */
  resource: string;
  publicGet?: PublicGet;
  accessTtlSeconds?: number;
  refreshDays?: number;
  /** How long the previous refresh token still works after rotation (a retried request). */
  graceSeconds?: number;
  maxSignInTries?: number;
}

const now = () => Date.now();
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
/** The name an app gives itself is shown to people: plain text only, no control characters. */
const appName = (v: unknown, fallback: string) =>
  String(v || fallback)
    .replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || fallback;
const noTrail = (u: string) => u.replace(/\/$/, '');

export class TokenError extends OAuthError {
  /** True when the token was ours and is merely old or its access was removed (not made up). */
  constructor(
    message: string,
    readonly genuine = false,
  ) {
    super(OAuthErrorCode.InvalidToken, message);
  }
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      ...extra,
    },
  });
}
const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

async function readForm(req: Request, max = 16 * 1024): Promise<URLSearchParams> {
  const text = await readText(req, max);
  return new URLSearchParams(text);
}
async function readText(req: Request, max: number): Promise<string> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > max) throw new Error('body too large');
  const text = await req.text();
  if (text.length > max) throw new Error('body too large');
  return text;
}

interface Pending {
  bind: string;
  client_id: string;
  client_name: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  exp: number;
  tries: number;
}
interface Code {
  person: string;
  client_id: string;
  client_name: string;
  redirectUri: string;
  codeChallenge: string;
  exp: number;
}

export function createAuthServer(opts: AuthServerOptions) {
  const issuer = noTrail(opts.issuer);
  const resource = opts.resource;
  const secure = issuer.startsWith('https:');
  const cookie = secure ? '__Host-vibelane_signin' : 'vibelane_signin';
  const accessTtl = opts.accessTtlSeconds ?? 3600;
  const refreshDays = opts.refreshDays ?? 60;
  const grace = (opts.graceSeconds ?? 60) * 1000;
  const maxTries = opts.maxSignInTries ?? 5;
  const publicGet = opts.publicGet ?? makePublicGet();
  const pending = new Map<string, Pending>();
  const codes = new Map<string, Code>();
  const cimdCache = new Map<string, { client: Client; exp: number }>();
  const sweep = (m: Map<string, { exp: number }>) => {
    for (const [k, v] of m) if (v.exp < now()) m.delete(k);
  };

  // ---------- access tokens: signed, short-lived, checked against the list on every request ----------
  const sign = (body: string) => createHmac('sha256', db().secret).update(body).digest('base64url');
  function mintAccess(g: Grant): string {
    const exp = Math.floor(now() / 1000) + accessTtl;
    const body = Buffer.from(
      JSON.stringify({ g: g.id, p: g.person, c: g.client, e: exp, r: resource }),
    ).toString('base64url');
    return `vla_${body}.${sign(body)}`;
  }

  /** Who is calling. Throws TokenError unless the token is ours, unexpired, for this resource, and the person is still on the list. */
  async function verifyAccessToken(token: string): Promise<AuthInfo> {
    const m = /^vla_([\w-]+)\.([\w-]+)$/.exec(token || '');
    if (!m || !same(sign(m[1]!), m[2]!)) throw new TokenError('Invalid access token');
    let t: { g: string; p: string; c: string; e: number; r: string };
    try {
      t = JSON.parse(Buffer.from(m[1]!, 'base64url').toString()) as typeof t;
    } catch {
      throw new TokenError('Invalid access token');
    }
    if (t.r !== resource) throw new TokenError('Token is for another resource');
    if (!(t.e > now() / 1000)) throw new TokenError('Token has expired', true);
    const d = db();
    const grant = d.grants.find((g) => g.id === t.g && g.person === t.p);
    const person = d.people.find((p) => p.id === t.p);
    if (!grant || !personActive(person)) throw new TokenError('Access was removed', true);
    if (now() - new Date(grant.last_used).getTime() > 10 * 60_000)
      mutate((x) => {
        const g = x.grants.find((y) => y.id === grant.id);
        if (g) g.last_used = iso(now());
      });
    return {
      token,
      clientId: t.c,
      scopes: ['mcp'],
      expiresAt: t.e,
      resource: new URL(resource),
      extra: { personId: person.id, name: person.name, grantId: grant.id },
    };
  }

  // ---------- clients ----------
  async function clientFromMetadataUrl(id: string): Promise<Client | undefined> {
    const hit = cimdCache.get(id);
    if (hit && hit.exp > now()) return hit.client;
    let u: URL;
    try {
      u = new URL(id);
    } catch {
      return undefined;
    }
    if (u.protocol !== 'https:' || u.pathname === '/' || u.hash) return undefined;
    let doc: { client_id?: unknown; redirect_uris?: unknown; client_name?: unknown };
    try {
      const r = await publicGet(id);
      if (r.status !== 200) return undefined;
      doc = JSON.parse(r.body) as typeof doc;
    } catch {
      return undefined;
    }
    const uris = doc.redirect_uris;
    if (
      doc.client_id !== id ||
      !Array.isArray(uris) ||
      !uris.length ||
      !uris.every((x) => typeof x === 'string' && URL.canParse(x) && redirectAllowed(x))
    )
      return undefined;
    const client: Client = {
      client_id: id,
      redirect_uris: (uris as string[]).slice(0, 20),
      client_name: appName(doc.client_name, u.hostname),
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      registered: iso(now()),
    };
    if (cimdCache.size > 500) cimdCache.clear();
    cimdCache.set(id, { client, exp: now() + 3600e3 });
    return client;
  }
  async function getClient(id: string | null): Promise<Client | undefined> {
    if (!id) return undefined;
    const c = db().clients[id];
    if (c) return c;
    return id.startsWith('https://') ? clientFromMetadataUrl(id) : undefined;
  }
  function redirectAllowed(x: string): boolean {
    const u = new URL(x);
    const loop = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (['javascript:', 'data:', 'file:', 'vbscript:'].includes(u.protocol)) return false;
    if (u.protocol === 'http:' && !loop) return false;
    return !u.hash;
  }

  // ---------- endpoints ----------
  const metadata = {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    revocation_endpoint: `${issuer}/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };

  /** Dynamic client registration: public clients only (no secrets to leak). */
  async function register(req: Request): Promise<Response> {
    let meta: { redirect_uris?: unknown; client_name?: unknown };
    try {
      meta = JSON.parse(await readText(req, 16 * 1024)) as typeof meta;
    } catch {
      return oauthError('invalid_client_metadata', 'Body must be JSON up to 16 KB');
    }
    const uris = meta.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10)
      return oauthError('invalid_redirect_uri', 'redirect_uris: 1 to 10 URIs are required');
    for (const x of uris)
      if (typeof x !== 'string' || !URL.canParse(x) || !redirectAllowed(x))
        return oauthError(
          'invalid_redirect_uri',
          `redirect_uri not allowed: ${String(x).slice(0, 100)}`,
        );
    const rec: Client = {
      client_id: `c_${rand(18)}`,
      client_name: appName(meta.client_name, 'MCP client'),
      redirect_uris: uris as string[],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      registered: iso(now()),
    };
    mutate((d) => {
      const used = new Set(d.grants.map((g) => g.client));
      const ids = Object.keys(d.clients);
      // Keep the list bounded: forget clients that never completed a sign-in, oldest first.
      if (ids.length >= 2000)
        for (const id of ids.filter((i) => !used.has(i)).slice(0, 500)) delete d.clients[id];
      d.clients[rec.client_id] = rec;
    });
    const { registered, ...out } = rec;
    return json({ ...out, client_id_issued_at: Math.floor(Date.parse(registered) / 1000) }, 201);
  }

  /** Step 1: show the sign-in page. Nothing is granted here. */
  async function authorize(req: Request): Promise<Response> {
    const lang = langOf(req);
    const q = new URL(req.url).searchParams;
    const client = await getClient(q.get('client_id'));
    if (!client)
      return htmlResponse(
        errorPage(
          lang,
          pickText(
            lang,
            'Неизвестное приложение. Подключите сервер в приложении заново.',
            'Unknown app. Connect the server in the app again.',
          ),
        ),
        400,
      );
    let redirectUri = q.get('redirect_uri');
    if (!redirectUri && client.redirect_uris.length === 1) redirectUri = client.redirect_uris[0]!;
    if (!redirectUri || !client.redirect_uris.includes(redirectUri))
      return htmlResponse(
        errorPage(
          lang,
          pickText(
            lang,
            'Адрес возврата приложения не совпадает с зарегистрированным.',
            'The app return address does not match the registered one.',
          ),
        ),
        400,
      );
    const state = q.get('state');
    const back = (error: string, description: string) => {
      const to = new URL(redirectUri);
      to.searchParams.set('error', error);
      to.searchParams.set('error_description', description);
      if (state !== null) to.searchParams.set('state', state);
      to.searchParams.set('iss', issuer);
      return new Response(null, { status: 302, headers: { location: to.href } });
    };
    if (q.get('response_type') !== 'code')
      return back('unsupported_response_type', 'Only code is supported');
    const challenge = q.get('code_challenge');
    if (
      !challenge ||
      q.get('code_challenge_method') !== 'S256' ||
      !/^[\w-]{43,128}$/.test(challenge)
    )
      return back('invalid_request', 'PKCE with S256 is required');
    const res = q.get('resource');
    if (res && noTrail(res) !== noTrail(resource))
      return back('invalid_target', 'This server issues tokens only for its own MCP endpoint');
    sweep(pending);
    while (pending.size >= 5000) pending.delete(pending.keys().next().value!);
    const rid = rand(24);
    const bind = rand(24);
    pending.set(rid, {
      bind: sha(bind),
      client_id: client.client_id,
      client_name: client.client_name,
      redirectUri,
      codeChallenge: challenge,
      state,
      exp: now() + 10 * 60e3,
      tries: 0,
    });
    return htmlResponse(
      signInPage(lang, { rid, app: client.client_name, redirectHost: new URL(redirectUri).host }),
      200,
      {
        'set-cookie': `${cookie}=${bind}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`,
      },
    );
  }

  /** Step 2: the person submitted the invite code. On success the code is used up and the app gets an authorization code. */
  async function signIn(req: Request, ip: string): Promise<Response> {
    const lang = langOf(req);
    let form: URLSearchParams;
    try {
      form = await readForm(req, 4096);
    } catch {
      return htmlResponse(signInPage(lang, { expired: true }), 400);
    }
    const rid = form.get('rid') ?? '';
    const p = pending.get(rid);
    const bind =
      (req.headers.get('cookie') ?? '')
        .split(/;\s*/)
        .map((c) => c.split('='))
        .find(([k]) => k === cookie)?.[1] ?? '';
    if (!p || p.exp < now() || !same(p.bind, sha(bind)))
      return htmlResponse(signInPage(lang, { expired: true }), 400);
    if (++p.tries > maxTries) {
      pending.delete(rid);
      audit('signin_locked', { ip, app: p.client_name });
      return htmlResponse(signInPage(lang, { expired: true }), 429);
    }
    const code = normCode(form.get('code'));
    const h = sha(code);
    const person =
      code.length < 12
        ? null
        : mutate((d) => {
            const inv = d.invites.find(
              (i) => i.hash === h && !i.used && new Date(i.expires) > new Date(),
            );
            const who = inv && d.people.find((x) => x.id === inv.person);
            if (!inv || !personActive(who)) return null;
            inv.used = iso(now());
            return who;
          });
    if (!person) {
      audit('signin_failed', { ip, app: p.client_name });
      return htmlResponse(
        signInPage(lang, {
          rid,
          app: p.client_name,
          redirectHost: new URL(p.redirectUri).host,
          error: true,
        }),
      );
    }
    pending.delete(rid);
    sweep(codes);
    const authCode = rand(32);
    codes.set(sha(authCode), {
      person: person.id,
      client_id: p.client_id,
      client_name: p.client_name,
      redirectUri: p.redirectUri,
      codeChallenge: p.codeChallenge,
      exp: now() + 5 * 60e3,
    });
    audit('signin_ok', { person: person.id, app: p.client_name, ip });
    const to = new URL(p.redirectUri);
    to.searchParams.set('code', authCode);
    to.searchParams.set('iss', issuer);
    if (p.state !== null) to.searchParams.set('state', p.state);
    return new Response(null, {
      status: 302,
      headers: {
        location: to.href,
        'cache-control': 'no-store',
        'set-cookie': `${cookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
      },
    });
  }

  function tokens(g: Grant, refresh: string) {
    return json({
      access_token: mintAccess(g),
      token_type: 'Bearer',
      expires_in: accessTtl,
      refresh_token: refresh,
      scope: 'mcp',
    });
  }

  async function token(req: Request): Promise<Response> {
    let form: URLSearchParams;
    try {
      form = await readForm(req);
    } catch {
      return oauthError('invalid_request', 'Form body up to 16 KB is required');
    }
    const basic = /^Basic\s+(.+)$/i.exec(req.headers.get('authorization') ?? '');
    const clientId =
      form.get('client_id') ??
      (basic
        ? decodeURIComponent(Buffer.from(basic[1]!, 'base64').toString().split(':')[0] ?? '')
        : null);
    const client = await getClient(clientId);
    if (!client) return oauthError('invalid_client', 'Unknown client', 401);
    const res = form.get('resource');
    if (res && noTrail(res) !== noTrail(resource))
      return oauthError('invalid_target', 'Unknown resource');

    if (form.get('grant_type') === 'authorization_code') {
      const key = sha(form.get('code') ?? '');
      const c = codes.get(key);
      codes.delete(key);
      if (!c || c.exp < now() || c.client_id !== client.client_id)
        return oauthError('invalid_grant', 'Invalid authorization code');
      const redirect = form.get('redirect_uri');
      if (redirect && redirect !== c.redirectUri)
        return oauthError('invalid_grant', 'redirect_uri does not match');
      const verifier = form.get('code_verifier') ?? '';
      const computed = createHash('sha256').update(verifier).digest('base64url');
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !same(computed, c.codeChallenge))
        return oauthError('invalid_grant', 'PKCE check failed');
      const refresh = `vlr_${rand(32)}`;
      const grant = mutate((d) => {
        const p = d.people.find((x) => x.id === c.person);
        if (!personActive(p)) return null;
        const g: Grant = {
          id: `g_${rand(9)}`,
          person: p.id,
          client: client.client_id,
          client_name: c.client_name,
          created: iso(now()),
          last_used: iso(now()),
          refresh: sha(refresh),
          prev: null,
          rotated: null,
          old: [],
          expires: iso(now() + refreshDays * 864e5),
        };
        d.grants.push(g);
        return g;
      });
      if (!grant) return oauthError('invalid_grant', 'Access was removed');
      audit('connected', { person: grant.person, app: grant.client_name });
      return tokens(grant, refresh);
    }

    if (form.get('grant_type') === 'refresh_token') {
      const h = sha(form.get('refresh_token') ?? '');
      const next = `vlr_${rand(32)}`;
      const grant = mutate((d) => {
        const g = d.grants.find(
          (x) => x.client === client.client_id && (x.refresh === h || x.prev === h),
        );
        if (!g) {
          // A token two or more rotations old came back: someone kept a copy. Drop the connection.
          const stale = d.grants.find((x) => x.old.includes(h));
          if (stale) {
            d.grants = d.grants.filter((x) => x !== stale);
            audit('refresh_reuse', { person: stale.person, app: stale.client_name });
          }
          return null;
        }
        const p = d.people.find((x) => x.id === g.person);
        if (!personActive(p) || new Date(g.expires) < new Date()) {
          d.grants = d.grants.filter((x) => x !== g);
          return null;
        }
        // The previous token stays valid for a short time so a retried request does not lock the person out.
        if (g.prev === h && now() - new Date(g.rotated ?? 0).getTime() > grace) {
          d.grants = d.grants.filter((x) => x !== g);
          audit('refresh_reuse', { person: g.person, app: g.client_name });
          return null;
        }
        g.old = [...g.old, ...(g.prev ? [g.prev] : [])].slice(-5);
        g.prev = g.refresh;
        g.refresh = sha(next);
        g.rotated = iso(now());
        g.last_used = iso(now());
        g.expires = iso(now() + refreshDays * 864e5);
        return g;
      });
      if (!grant) return oauthError('invalid_grant', 'Refresh token is not valid. Connect again.');
      return tokens(grant, next);
    }
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
  }

  /** RFC 7009: always 200, even for unknown tokens. */
  async function revoke(req: Request): Promise<Response> {
    let form: URLSearchParams;
    try {
      form = await readForm(req);
    } catch {
      return oauthError('invalid_request', 'Form body up to 16 KB is required');
    }
    const tok = form.get('token') ?? '';
    const clientId = form.get('client_id');
    const h = sha(tok);
    let gid: string | null = null;
    const m = /^vla_([\w-]+)\.([\w-]+)$/.exec(tok);
    if (m && same(sign(m[1]!), m[2]!))
      try {
        gid = (JSON.parse(Buffer.from(m[1]!, 'base64url').toString()) as { g: string }).g;
      } catch {
        // not ours
      }
    mutate((d) => {
      d.grants = d.grants.filter(
        (g) => !(g.client === clientId && (g.refresh === h || g.prev === h || g.id === gid)),
      );
    });
    return json({});
  }

  return { metadata, register, authorize, signIn, token, revoke, verifyAccessToken };
}

function pickText(lang: Lang, ru: string, en: string): string {
  return lang === 'ru' ? ru : en;
}

export type AuthServer = ReturnType<typeof createAuthServer>;
