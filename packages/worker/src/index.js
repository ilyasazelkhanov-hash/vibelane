// vibelane remote server (mode 2) on Cloudflare Workers Free.
// Sign-in: @cloudflare/workers-oauth-provider (OAuth 2.1, PKCE, dynamic registration and CIMD) with GitHub as the way
// to prove who you are. Only GitHub logins on the allow list get in; the list lives in KV (ACCESS_KV), not in the code:
//   npx wrangler kv key put --binding ACCESS_KV github:<login> 1 --remote
// Removing the key closes access on the next request. The GitHub token is used once to learn the login and is not kept.
import OAuthProvider, {
  AuthorizationError,
  CimdFetchError,
  authorizationErrorRedirect,
} from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { consentPage, htmlHeaders, messagePage } from './pages.js';
import { createLightServer } from './tools.js';

const SCOPES = ['mcp'];
const allowKey = (login) => `github:${String(login).toLowerCase()}`;
const langOf = (req, env) =>
  env.VIBELANE_LANG === 'ru' || env.VIBELANE_LANG === 'en'
    ? env.VIBELANE_LANG
    : /^(ru|kk)\b/i.test(req.headers.get('accept-language') ?? '')
      ? 'ru'
      : 'en';

async function s256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Exchanges GitHub's code and returns the login. Override in tests through env.GITHUB_FETCH. */
async function githubLogin(env, code, verifier, redirectUri) {
  const f = env.GITHUB_FETCH ?? fetch;
  const tokenRes = await f('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }).toString(),
  });
  const tok = await tokenRes.json();
  if (!tok.access_token) throw new Error('GitHub did not give a token');
  const userRes = await f('https://api.github.com/user', {
    headers: {
      authorization: `Bearer ${tok.access_token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'vibelane-mcp',
    },
  });
  const user = await userRes.json();
  if (!user.login) throw new Error('GitHub did not return a login');
  return { login: user.login, id: String(user.id) };
}

const html = (body, status = 200, headers) =>
  new Response(body, { status, headers: htmlHeaders(headers) });

/** Pages and the sign-in steps: everything outside /mcp. */
const defaultHandler = {
  async fetch(req, env) {
    const url = new URL(req.url);
    const lang = langOf(req, env);
    const oauth = env.OAUTH_PROVIDER;
    try {
      if (url.pathname === '/' || (url.pathname === '/mcp' && req.method === 'GET'))
        return html(messagePage(lang, 'info', `${url.origin}/mcp`));
      if (url.pathname === '/authorize' && req.method === 'GET') {
        const request = await oauth.parseAuthRequest(req);
        const details = await oauth.describeConsent(request);
        const consent = await oauth.beginConsent(request);
        return html(consentPage(lang, details, consent.handle), 200, consent.headers);
      }
      if (url.pathname === '/authorize' && req.method === 'POST') {
        const form = await req.formData();
        const handle = String(form.get('handle'));
        if (form.get('decision') !== 'approve') {
          const denied = await oauth.denyConsent(req, handle);
          return new Response(null, { status: 302, headers: denied.headers });
        }
        const approved = await oauth.approveConsent(req, handle, { scope: SCOPES });
        const verifier = crypto.randomUUID() + crypto.randomUUID();
        const { state, headers } = await oauth.beginUpstream(approved.request, {
          data: { verifier },
          headers: approved.headers,
        });
        const gh = new URL('https://github.com/login/oauth/authorize');
        gh.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
        gh.searchParams.set('redirect_uri', `${url.origin}/callback`);
        gh.searchParams.set('scope', 'read:user');
        gh.searchParams.set('state', state);
        gh.searchParams.set('code_challenge', await s256(verifier));
        gh.searchParams.set('code_challenge_method', 'S256');
        gh.searchParams.set('allow_signup', 'false');
        headers.set('location', gh.href);
        return new Response(null, { status: 302, headers });
      }
      if (url.pathname === '/callback' && req.method === 'GET') {
        const { request, data, headers } = await oauth.finishUpstream(req);
        const code = url.searchParams.get('code');
        if (url.searchParams.get('error') || !code) {
          headers.set('location', authorizationErrorRedirect(request, 'access_denied'));
          return new Response(null, { status: 302, headers });
        }
        const user = await githubLogin(env, code, data.verifier, `${url.origin}/callback`);
        if (!(await env.ACCESS_KV.get(allowKey(user.login)))) {
          console.log(JSON.stringify({ event: 'signin_refused', login: user.login }));
          return html(messagePage(lang, 'notAllowed', user.login), 403, headers);
        }
        const { redirectTo } = await oauth.completeAuthorization({
          request,
          userId: `github-${user.id}`,
          metadata: { login: user.login },
          scope: request.scope.filter((s) => SCOPES.includes(s)),
          props: { login: user.login, githubId: user.id },
        });
        console.log(JSON.stringify({ event: 'signin_ok', login: user.login }));
        headers.set('location', redirectTo);
        return new Response(null, { status: 302, headers });
      }
      if (url.pathname === '/health') return Response.json({ ok: true });
      return Response.json({ error: 'not found' }, { status: 404 });
    } catch (e) {
      if (e instanceof AuthorizationError && e.redirectTo)
        return Response.redirect(e.redirectTo, 302);
      if (e instanceof AuthorizationError || e instanceof CimdFetchError)
        return html(messagePage(lang, 'expired'), 400);
      throw e;
    }
  },
};

/** The MCP endpoint. The provider has checked the token; the allow list is checked again on every request. */
const apiHandler = {
  async fetch(req, env, ctx) {
    const login = ctx.props?.login;
    if (!login || !(await env.ACCESS_KV.get(allowKey(login))))
      return Response.json(
        {
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Access was removed. Ask the owner.' },
          id: null,
        },
        { status: 403 },
      );
    const lang = langOf(req, env);
    const handler = createMcpHandler(() => createLightServer({ lang, login }), {
      onerror: (e) => console.error(`[vibelane] ${e.message}`),
    });
    return handler.fetch(req);
  },
};

export function createProvider(origin) {
  return new OAuthProvider({
    apiRoute: '/mcp',
    apiHandler,
    defaultHandler,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/token',
    clientRegistrationEndpoint: '/register',
    scopesSupported: SCOPES,
    requiredScopes: SCOPES,
    clientIdMetadataDocumentEnabled: true,
    ...(origin ? { resourceMetadata: { resource: `${origin}/mcp` } } : {}),
  });
}

// The public address comes from the request, so the same code works on any workers.dev name or own domain.
// PUBLIC_URL (a var in wrangler.jsonc) pins it when set.
const providers = new Map();
export default {
  fetch(req, env, ctx) {
    const origin = env.PUBLIC_URL ? new URL(env.PUBLIC_URL).origin : new URL(req.url).origin;
    let provider = providers.get(origin);
    if (!provider) {
      provider = createProvider(origin);
      if (providers.size < 8) providers.set(origin, provider);
    }
    return provider.fetch(req, env, ctx);
  },
};
