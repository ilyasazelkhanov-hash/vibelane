// Access list of the team server (mode 3): people, one-time invite codes, OAuth clients and connections.
// One JSON file, written atomically under a lock, so `vibelane people ...` can change it while the server runs:
// removing a person takes effect on their next request. Invite codes and refresh tokens are kept only as SHA-256 hashes.
import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface Person {
  id: string;
  name: string;
  active: boolean;
  created: string;
  expires: string | null;
}
export interface Invite {
  hash: string;
  person: string;
  created: string;
  expires: string;
  used: string | null;
}
export interface Client {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: 'none';
  grant_types: string[];
  response_types: string[];
  registered: string;
}
export interface Grant {
  id: string;
  person: string;
  client: string;
  client_name: string;
  created: string;
  last_used: string;
  refresh: string;
  prev: string | null;
  rotated: string | null;
  old: string[];
  expires: string;
}
export interface Db {
  version: 1;
  secret: string;
  people: Person[];
  invites: Invite[];
  clients: Record<string, Client>;
  grants: Grant[];
}

/** Where the list, the audit log and people's folders live: VIBELANE_DATA_DIR or ~/.vibelane/team. */
export function dataDir(): string {
  const v = process.env.VIBELANE_DATA_DIR;
  const dir = v
    ? resolve(v.replace(/^~(?=$|[\\/])/, homedir()))
    : join(homedir(), '.vibelane', 'team');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
const file = () => join(dataDir(), 'access.json');
const empty = (): Db => ({
  version: 1,
  secret: randomBytes(32).toString('base64url'),
  people: [],
  invites: [],
  clients: {},
  grants: [],
});

export const sha = (s: string) => createHash('sha256').update(String(s)).digest('hex');
export const rand = (n = 24) => randomBytes(n).toString('base64url');
export const iso = (t: number) => new Date(t).toISOString();

let cache: Db | null = null;
let cacheStamp = '';
function read(): Db | null {
  const f = file();
  let st;
  try {
    st = statSync(f);
  } catch {
    return null;
  }
  const stamp = `${st.mtimeMs}:${st.size}:${st.ino}`;
  if (cache && stamp === cacheStamp) return cache;
  cache = { ...empty(), ...(JSON.parse(readFileSync(f, 'utf8')) as Partial<Db>) } as Db;
  cacheStamp = stamp;
  return cache;
}
function write(d: Db): void {
  const f = file();
  const tmp = `${f}.${process.pid}.${rand(4)}.tmp`;
  writeFileSync(tmp, JSON.stringify(d, null, 1), { mode: 0o600 });
  renameSync(tmp, f);
  cache = null;
}
function lock(): () => void {
  const l = `${file()}.lock`;
  const t0 = Date.now();
  for (;;) {
    try {
      closeSync(openSync(l, 'wx'));
      return () => rmSync(l, { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      try {
        if (Date.now() - statSync(l).mtimeMs > 10_000) rmSync(l, { force: true });
      } catch {
        // the other command just finished
      }
      if (Date.now() - t0 > 5000)
        throw new Error(
          'Список доступа занят другой командой. Повторите через несколько секунд. / The access list is busy: try again in a few seconds.',
          { cause: e },
        );
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
}

/** The current access list. Do not change the returned object: use mutate. */
export function db(): Db {
  const d = read();
  if (d) return d;
  mutate(() => undefined);
  return read()!;
}

/** Changes the access list under the lock. fn gets a fresh copy; its result is returned. */
export function mutate<T>(fn: (d: Db) => T): T {
  const unlock = lock();
  try {
    cache = null;
    const d = structuredClone(read() ?? empty());
    const r = fn(d);
    write(d);
    return r;
  } finally {
    unlock();
  }
}

// ---------- people ----------
// Names are compared without case, extra spaces and invisible marks, so two names that look the same are the same.
const visible = (n: unknown) =>
  String(n ?? '')
    .normalize('NFC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
export const nameKey = (n: unknown) => visible(n).toLowerCase();

export class PeopleError extends Error {
  constructor(
    message: string,
    readonly next?: 'list' | 'invite' | 'restore' | 'remove',
  ) {
    super(message);
  }
}

function findPerson(d: Db, ref: string): Person | undefined {
  const byId = d.people.find((p) => p.id === ref);
  if (byId) return byId;
  for (const same of [
    d.people.filter((p) => p.name === ref),
    d.people.filter((p) => nameKey(p.name) === nameKey(ref)),
  ]) {
    if (same.length === 1) return same[0];
    if (same.length > 1)
      throw new PeopleError(
        `Под именем «${ref}» несколько человек (${same.map((p) => p.id).join(', ')}): укажите id. / Several people share this name: use the id.`,
        'list',
      );
  }
  return undefined;
}
const noPerson = (ref: string) =>
  new PeopleError(`В списке нет человека «${ref}». / No person "${ref}" on the list.`, 'list');

export const personActive = (p: Person | undefined | null): p is Person =>
  !!p && p.active !== false && (!p.expires || new Date(p.expires) > new Date());

export function addPerson(name: string, days?: number): Person {
  name = visible(name);
  if (!name) throw new PeopleError('Укажите имя. / A name is required.');
  if (
    name.length > 80 ||
    name.startsWith('-') ||
    /[\p{Cc}\u2028\u2029"`$\\<>]/u.test(name) ||
    /^p_[\w-]+$/.test(name) ||
    !/[\p{L}\p{N}]/u.test(name)
  )
    throw new PeopleError(
      'Имя: до 80 знаков, с буквами или цифрами, без кавычек, скобок < >, знаков $ ` и обратной черты. / Bad name: up to 80 characters, letters or digits, no quotes, < >, $, ` or backslash.',
    );
  return mutate((d) => {
    const same = d.people.find((p) => nameKey(p.name) === nameKey(name));
    if (same)
      throw new PeopleError(
        `«${same.name}» уже есть в списке. / ${same.name} is already on the list.`,
        personActive(same) ? 'invite' : 'restore',
      );
    const p: Person = {
      id: `p_${rand(6)}`,
      name,
      active: true,
      created: iso(Date.now()),
      expires: days ? iso(Date.now() + days * 864e5) : null,
    };
    d.people.push(p);
    return p;
  });
}

/** Turns a person off (drops their connections and invites at once) or back on. */
export function setPersonActive(ref: string, active: boolean, days?: number): Person {
  return mutate((d) => {
    const p = findPerson(d, ref);
    if (!p) throw noPerson(ref);
    p.active = active;
    if (active && days) p.expires = iso(Date.now() + days * 864e5);
    if (active && !days && p.expires && new Date(p.expires) <= new Date())
      throw new PeopleError(
        `У «${p.name}» срок доступа истёк: укажите новый, например --days 30. / The term has run out: give --days N.`,
      );
    if (!active) {
      d.grants = d.grants.filter((g) => g.person !== p.id);
      d.invites = d.invites.filter((i) => i.person !== p.id);
    }
    return p;
  });
}

/** Takes a person off the list for good, after their access was closed. */
export function deletePerson(ref: string): Person {
  return mutate((d) => {
    const p = findPerson(d, ref);
    if (!p) throw noPerson(ref);
    if (p.active !== false)
      throw new PeopleError(
        `Сначала закройте доступ «${p.name}». / Close the access first.`,
        'remove',
      );
    d.people = d.people.filter((x) => x.id !== p.id);
    d.grants = d.grants.filter((g) => g.person !== p.id);
    d.invites = d.invites.filter((i) => i.person !== p.id);
    return p;
  });
}

export const normCode = (c: unknown) =>
  String(c ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

/** A one-time code the person types on the sign-in page. Only its hash is stored. */
export function newInvite(ref: string, days = 14): { code: string; person: Person } {
  const code = `VL-${randomBytes(15).toString('hex').toUpperCase().match(/.{5}/g)!.join('-')}`;
  const person = mutate((d) => {
    const p = findPerson(d, ref);
    if (!p) throw noPerson(ref);
    if (!personActive(p as Person | undefined))
      throw new PeopleError(
        `У «${p.name}» доступ закрыт или истёк. / ${p.name} has no access now.`,
        'restore',
      );
    d.invites = d.invites.filter((i) => new Date(i.expires) > new Date() && !i.used);
    d.invites.push({
      hash: sha(normCode(code)),
      person: p.id,
      created: iso(Date.now()),
      expires: iso(Date.now() + days * 864e5),
      used: null,
    });
    return p;
  });
  return { code, person };
}

export interface PersonView extends Person {
  usable: boolean;
  connections: { app: string; since: string; last_used: string }[];
  open_invites: number;
}
export function listPeople(): PersonView[] {
  const d = db();
  return d.people.map((p) => ({
    ...p,
    usable: personActive(p),
    connections: d.grants
      .filter((g) => g.person === p.id)
      .map((g) => ({ app: g.client_name, since: g.created, last_used: g.last_used })),
    open_invites: d.invites.filter(
      (i) => i.person === p.id && !i.used && new Date(i.expires) > new Date(),
    ).length,
  }));
}

/** The person's own folder: tools run only inside it. */
export function personRoot(id: string): string {
  if (!/^p_[\w-]+$/.test(id)) throw new Error('bad person id');
  const dir = join(dataDir(), 'people', id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return realpathSync(dir);
}

export function audit(event: string, detail: Record<string, unknown> = {}): void {
  try {
    appendFileSync(
      join(dataDir(), 'audit.log'),
      `${JSON.stringify({ t: iso(Date.now()), event, ...detail })}\n`,
      { mode: 0o600 },
    );
  } catch {
    // the log must never stop the server
  }
}
