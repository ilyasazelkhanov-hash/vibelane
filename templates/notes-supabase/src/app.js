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

function renderNotes(notes) {
  const list = $('list');
  list.replaceChildren();
  for (const note of notes) {
    const item = document.createElement('li');
    const text = document.createElement('p');
    text.textContent = note.body; // textContent, never innerHTML: notes are plain text
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'Delete';
    remove.setAttribute('aria-label', `Delete note: ${note.body.slice(0, 40)}`);
    remove.addEventListener('click', async () => {
      await api(`/rest/v1/notes?id=eq.${encodeURIComponent(note.id)}`, { method: 'DELETE' });
      await show();
    });
    item.append(text, remove);
    list.append(item);
  }
  if (!notes.length) status('No notes yet.');
}

async function show() {
  const signedIn = Boolean(session());
  $('auth').hidden = signedIn;
  $('notes').hidden = !signedIn;
  status('');
  if (signedIn) {
    try {
      renderNotes(await api('/rest/v1/notes?select=id,body,created_at&order=created_at.desc'));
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
  const body = String(new FormData(event.target).get('body')).trim();
  if (!body) return;
  try {
    await api('/rest/v1/notes', { method: 'POST', body: { body }, prefer: 'return=minimal' });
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
} else {
  show();
}
