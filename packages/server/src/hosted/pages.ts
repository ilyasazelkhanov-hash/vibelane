// HTML pages of the team server: sign-in with an invite code, the address page and errors.
// Every value is escaped. Language follows the browser (Russian or English).
import type { Lang } from '../i18n.js';

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export function langOf(req: Request): Lang {
  const forced = process.env.VIBELANE_LANG?.toLowerCase();
  if (forced === 'ru' || forced === 'en') return forced;
  return /^(ru|kk)\b/i.test(req.headers.get('accept-language') ?? '') ? 'ru' : 'en';
}

function page(lang: Lang, title: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#1a1a1a;background:#fafafa}
h1{font-size:1.4rem}code,input{font:inherit}input{width:100%;padding:.6rem;border:1px solid #888;border-radius:.4rem;box-sizing:border-box;letter-spacing:.05em}
button{margin-top:1rem;padding:.6rem 1.2rem;border:0;border-radius:.4rem;background:#1a56db;color:#fff;font:inherit;cursor:pointer}
.err{color:#b42318}.muted{color:#555;font-size:.9rem}code{background:#eee;padding:.1rem .3rem;border-radius:.2rem;word-break:break-all}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}input{background:#222;color:#eee}code{background:#333}.muted{color:#aaa}}
</style></head><body>${body}<footer class="muted">${lang === 'ru' ? 'Автор: Ильяс Азелханов' : 'Author: Ilyas Azelkhanov'}. Telegram: <a href="https://t.me/elazart">@elazart</a>, Instagram: @elazart</footer></body></html>`;
}

const T = {
  signTitle: { ru: 'Вход в vibelane', en: 'Sign in to vibelane' },
  asks: {
    ru: 'Приложение «{app}» просит доступ к командному серверу vibelane.',
    en: 'The app "{app}" asks for access to the vibelane team server.',
  },
  back: {
    ru: 'После входа вы вернётесь на {host}.',
    en: 'After signing in you will go back to {host}.',
  },
  code: { ru: 'Код приглашения', en: 'Invite code' },
  hint: {
    ru: 'Код выдаёт владелец сервера командой vibelane people add. Он работает один раз.',
    en: 'The server owner gives you the code with vibelane people add. It works once.',
  },
  bad: {
    ru: 'Код не подошёл: он неверный, уже использован или истёк. Проверьте его или попросите у владельца новый.',
    en: 'The code did not work: it is wrong, already used or expired. Check it or ask the owner for a new one.',
  },
  go: { ru: 'Войти', en: 'Sign in' },
  expired: {
    ru: 'Страница входа устарела или попыток было слишком много. Вернитесь в приложение и подключите сервер заново.',
    en: 'This sign-in page has expired or had too many attempts. Go back to the app and connect the server again.',
  },
  infoTitle: { ru: 'Командный сервер vibelane', en: 'vibelane team server' },
  info: {
    ru: 'Это адрес MCP-сервера. Добавьте его в Claude, ChatGPT, Codex или другое приложение как удалённый MCP-сервер:',
    en: 'This is an MCP server address. Add it to Claude, ChatGPT, Codex or another app as a remote MCP server:',
  },
  info2: {
    ru: 'При подключении откроется страница входа: введите код приглашения от владельца сервера.',
    en: 'When you connect, a sign-in page opens: type the invite code from the server owner.',
  },
} satisfies Record<string, Record<Lang, string>>;

const tr = (k: keyof typeof T, lang: Lang, vars: Record<string, string> = {}) =>
  T[k][lang].replace(/\{(\w+)\}/g, (_, v: string) => esc(vars[v] ?? ''));

export function signInPage(
  lang: Lang,
  o: { rid?: string; app?: string; redirectHost?: string; error?: boolean; expired?: boolean },
): string {
  if (o.expired)
    return page(
      lang,
      T.signTitle[lang],
      `<h1>${T.signTitle[lang]}</h1><p class="err">${T.expired[lang]}</p>`,
    );
  return page(
    lang,
    T.signTitle[lang],
    `<h1>${T.signTitle[lang]}</h1>
<p>${tr('asks', lang, { app: o.app ?? '' })}</p>
${o.error ? `<p class="err" role="alert">${T.bad[lang]}</p>` : ''}
<form method="post" action="/signin">
<input type="hidden" name="rid" value="${esc(o.rid)}">
<label for="code">${T.code[lang]}</label>
<input id="code" name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required autofocus placeholder="VL-XXXXX-XXXXX-...">
<button type="submit">${T.go[lang]}</button>
</form>
<p class="muted">${T.hint[lang]}<br>${tr('back', lang, { host: o.redirectHost ?? '' })}</p>`,
  );
}

export function infoPage(lang: Lang, mcpUrl: string): string {
  return page(
    lang,
    T.infoTitle[lang],
    `<h1>${T.infoTitle[lang]}</h1><p>${T.info[lang]}</p><p><code>${esc(mcpUrl)}</code></p><p class="muted">${T.info2[lang]}</p>`,
  );
}

export function errorPage(lang: Lang, message: string): string {
  return page(
    lang,
    T.signTitle[lang],
    `<h1>${T.signTitle[lang]}</h1><p class="err">${esc(message)}</p>`,
  );
}

export function htmlResponse(
  html: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      ...headers,
    },
  });
}
