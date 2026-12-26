// Notes app: sign-in with email and password, notes stored in Supabase.
// Only the public (publishable) key is used here. Who sees which notes is decided in the
// database by row-level security (supabase/migrations), not in this file.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const $ = (id) => document.getElementById(id);
const status = (text) => ($('status').textContent = text);
const SESSION = 'notes-session';

function session() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION) ?? 'null');
  } catch {
    return null;
  }
}

async function api(path, { method = 'GET', body, auth = true, prefer } = {}) {
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' };
  const s = session();
  if (auth && s) headers.authorization = `Bearer ${s.access_token}`;
  if (prefer) headers.prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(data?.msg ?? data?.message ?? data?.error_description ?? `HTTP ${res.status}`);
  return data;
}

async function signIn(email, password, create) {
  const data = create
    ? await api('/auth/v1/signup', { method: 'POST', body: { email, password }, auth: false })
    : await api('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { email, password },
        auth: false,
      });
  if (!data?.access_token) {
    status('Check your email to confirm the account, then sign in.');
    return;
  }
  sessionStorage.setItem(SESSION, JSON.stringify({ access_token: data.access_token }));
  await show();
}

const rpc = (name, body) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body });

function button(label, note, action) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'secondary';
  b.textContent = label;
  b.setAttribute('aria-label', `${label}: ${note.title.slice(0, 40)}`);
  b.addEventListener('click', () => action().catch((e) => status(e.message)));
  return b;
}

function renderNotes(notes) {
  const list = $('list');
  list.replaceChildren();
  for (const note of notes) {
    const item = document.createElement('li');
    const text = document.createElement('div');
    // textContent, never innerHTML: notes are plain text
    const title = document.createElement('h2');
    title.textContent = note.title;
    const body = document.createElement('p');
    body.textContent = note.body;
    text.append(title, body);
    const path = `/rest/v1/notes?id=eq.${encodeURIComponent(note.id)}`;
    item.append(
      text,
      button('Change', note, async () => {
        const next = prompt('Text of the note', note.body);
        if (next === null) return;
        await api(path, { method: 'PATCH', body: { body: next } });
        await show();
      }),
      button('Share', note, async () => {
        const code = await rpc('share_note', { note_id: note.id });
        status(`Link: ${location.origin}${location.pathname}#${encodeURIComponent(code)}`);
      }),
      button('Stop sharing', note, async () => {
        await rpc('unshare_note', { note_id: note.id });
        status('The link no longer works.');
      }),
      button('Delete', note, async () => {
        await api(path, { method: 'DELETE' });
        await show();
      }),
    );
    list.append(item);
  }
  if (!notes.length) status('No notes yet.');
}

/** A link looks like …/#<code>: the part after # is never sent to the web server. */
async function openLink(code) {
  const [note] = await rpc('get_shared_note', { token: code });
  if (!note) return status('This link does not work any more.');
  $('shared-title').textContent = note.title;
  $('shared-body').textContent = note.body;
  $('shared').hidden = false;
}

async function show() {
  const signedIn = Boolean(session());
  $('auth').hidden = signedIn;
  $('notes').hidden = !signedIn;
  status('');
  if (signedIn) {
    try {
      renderNotes(await api('/rest/v1/notes?select=id,title,body&order=created_at.desc'));
    } catch (e) {
      if (/JWT|expired|401/i.test(e.message)) {
        sessionStorage.removeItem(SESSION);
        return show();
      }
      status(`Could not load notes: ${e.message}`);
    }
  }
}

$('auth').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const create = event.submitter?.value === 'signup';
  try {
    await signIn(String(form.get('email')), String(form.get('password')), create);
  } catch (e) {
    status(e.message);
  }
});

$('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const body = { title: String(form.get('title')).trim(), body: String(form.get('body')) };
  if (!body.title) return;
  try {
    await api('/rest/v1/notes', { method: 'POST', body, prefer: 'return=minimal' });
    event.target.reset();
    await show();
  } catch (e) {
    status(`Could not save: ${e.message}`);
  }
});

$('signout').addEventListener('click', () => {
  sessionStorage.removeItem(SESSION);
  show();
});

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  status('Not configured yet: set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, then build again.');
} else if (location.hash.length > 1) {
  openLink(decodeURIComponent(location.hash.slice(1))).catch((e) => status(e.message));
} else {
  show();
}
