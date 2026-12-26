// Pages of the remote server: the consent page before GitHub sign-in, and short messages. Everything is escaped.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function htmlHeaders(extra) {
  const h = new Headers(extra);
  h.set('content-type', 'text/html; charset=utf-8');
  h.set('cache-control', 'no-store');
  h.set('x-content-type-options', 'nosniff');
  h.set('referrer-policy', 'no-referrer');
  if (!h.has('content-security-policy'))
    h.set(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
  return h;
}

const shell = (lang, title, body) =>
  `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem}button{padding:.6rem 1.2rem;margin-right:.5rem;font:inherit;border-radius:.4rem;border:1px solid #888;cursor:pointer}.go{background:#1a56db;color:#fff;border:0}.warn{color:#b42318}code{background:#eee;padding:.1rem .3rem;word-break:break-all}</style></head><body>${body}<footer>${lang === 'ru' ? 'Автор: Ильяс Азелханов' : 'Author: Ilyas Azelkhanov'}. Telegram: <a href="https://t.me/elazart">@elazart</a>, Instagram: @elazart</footer></body></html>`;

const T = {
  title: { ru: 'Подключение vibelane', en: 'Connect vibelane' },
  ask: {
    ru: 'Разрешить приложению «{name}» пользоваться vibelane от вашего имени?',
    en: 'Allow "{name}" to use vibelane for you?',
  },
  verified: { ru: 'Приложение опубликовано на {domain}.', en: 'Published by {domain}.' },
  unverified: {
    ru: 'Приложение назвало себя само: имя не проверено.',
    en: 'This app named itself: the name is not verified.',
  },
  to: { ru: 'Доступ уйдёт на {host}.', en: 'Access will be sent to {host}.' },
  local: {
    ru: 'Доступ уйдёт программе на вашем компьютере. Продолжайте, только если вы сами только что начали подключение.',
    en: 'Access goes to a program on your computer. Continue only if you just started connecting from it.',
  },
  next: {
    ru: 'Дальше GitHub попросит подтвердить, что это вы.',
    en: 'Next, GitHub asks you to confirm it is you.',
  },
  allow: { ru: 'Разрешить и войти через GitHub', en: 'Allow and sign in with GitHub' },
  deny: { ru: 'Отказать', en: 'Deny' },
  info: {
    ru: 'Это адрес удалённого MCP-сервера vibelane. Добавьте его в приложение как удалённый MCP-сервер: <code>{url}</code>',
    en: 'This is the vibelane remote MCP server. Add it to your app as a remote MCP server: <code>{url}</code>',
  },
  notAllowed: {
    ru: 'Аккаунта GitHub «{login}» нет в списке разрешённых. Попросите владельца сервера добавить его.',
    en: 'The GitHub account "{login}" is not on the allow list. Ask the server owner to add it.',
  },
  expired: {
    ru: 'Страница устарела или открыта в другом браузере. Вернитесь в приложение и подключите сервер заново.',
    en: 'This page has expired or was opened in another browser. Go back to the app and connect again.',
  },
};
const tr = (key, lang, vars = {}) => T[key][lang].replace(/\{(\w+)\}/g, (_, k) => esc(vars[k]));

export function consentPage(lang, d, handle) {
  return shell(
    lang,
    T.title[lang],
    `<h1>${T.title[lang]}</h1>
<p>${tr('ask', lang, { name: d.clientName })}</p>
<p>${d.clientDomain ? tr('verified', lang, { domain: d.clientDomain }) : T.unverified[lang]} ${tr('to', lang, { host: d.redirectHost })}</p>
${d.redirectIsLoopback ? `<p class="warn">${T.local[lang]}</p>` : ''}
<p>${T.next[lang]}</p>
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${esc(handle)}">
<button class="go" name="decision" value="approve">${T.allow[lang]}</button><button name="decision" value="deny">${T.deny[lang]}</button>
</form>`,
  );
}

/** kind: info (arg = MCP url), notAllowed (arg = login), expired. */
export function messagePage(lang, kind, arg = '') {
  const body =
    kind === 'info'
      ? `<p>${T.info[lang].replace('{url}', esc(arg))}</p>`
      : `<p class="warn">${tr(kind, lang, { login: arg })}</p>`;
  return shell(lang, T.title[lang], `<h1>${T.title[lang]}</h1>${body}`);
}
