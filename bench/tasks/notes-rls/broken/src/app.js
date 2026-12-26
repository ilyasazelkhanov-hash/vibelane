import { settings } from './config.js';

const call = (path, body) =>
  fetch(`${settings.SUPABASE_URL}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: settings.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  }).then((r) => r.json());

const code = location.hash.slice(1);
const notes = code ? await call('rpc/get_shared_note', { token: code }) : await call('notes');
for (const note of notes) {
  const item = document.createElement('li');
  item.textContent = `${note.title}: ${note.body}`;
  document.getElementById('list').append(item);
}
