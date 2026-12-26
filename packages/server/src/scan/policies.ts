// Reads row-level security from SQL migrations: which tables have it, and what each policy really
// lets people do. A policy that is always true protects nothing, so counting policies is not enough.
//
// What it cannot see: policies built from strings (execute format(…)), what your own functions
// decide (is_admin(), security definer functions), and changes made in the dashboard.
import { pick } from '../i18n.js';
import { Cursor, isOp, isWord, splitTop, tokenize, type Token } from './sql.js';

export interface TableRls {
  table: string;
  kind: 'table' | 'view';
  rls: boolean;
  policies: number;
  /** Open doors: publishing is blocked. */
  problems: string[];
  /** Open on purpose, as far as the migrations tell: named, not blocked. */
  notes: string[];
  /** The person marked it public in a migration. */
  publicRead: boolean;
}

type Command = 'select' | 'insert' | 'update' | 'delete';
const COMMANDS: Command[] = ['select', 'insert', 'update', 'delete'];
/** Who a condition lets in: nobody in particular, everyone with an account, or everyone. */
type Reach = 0 | 1 | 2;

interface Policy {
  name: string;
  restrictive: boolean;
  command: Command | 'all';
  roles: string[];
  using: Token[] | null;
  check: Token[] | null;
}
interface Table {
  rls: boolean;
  /** Rows belong to people: a column points at auth.users, defaults to auth.uid() or is named so. */
  owned: boolean;
  policies: Policy[];
}
interface View {
  text: Token[];
  invoker: boolean;
  closedFor: Set<string>;
}

const OWNER_COLUMN =
  /^(user_?id|owner(_?id)?|author(_?id)?|created_by|profile_?id|account_?id|customer_?id|member_?id)$/;

const text = (tokens: Token[]) => tokens.map((t) => t.v).join(' ');

function hasOwner(tokens: Token[]): boolean {
  if (/\bauth \. (users|uid)\b/.test(text(tokens))) return true;
  return splitTop(tokens, (t) => isOp(t, ',')).some(
    ([first]) => first?.t === 'word' && OWNER_COLUMN.test(first.v),
  );
}

/** Takes off brackets around the whole expression and a plain (select …) wrapper. */
function unwrap(tokens: Token[]): Token[] {
  let e = tokens;
  for (;;) {
    if (isOp(e[0], '(')) {
      const c = new Cursor(e);
      const inner = c.group()!;
      if (c.i >= e.length) {
        e = inner;
        continue;
      }
    }
    if (isWord(e[0], 'select') && !e.some((t) => isWord(t, 'from'))) {
      e = e.slice(1);
      continue;
    }
    return e;
  }
}

/** Who gets past a condition no matter which row it is about. Anything unknown counts as limited. */
export function reach(tokens: Token[]): Reach {
  const e = unwrap(tokens);
  const or = splitTop(e, (t) => isWord(t, 'or'));
  if (or.length > 1) return Math.max(...or.map(reach)) as Reach;
  const and = splitTop(e, (t) => isWord(t, 'and'));
  if (and.length > 1) return Math.min(...and.map(reach)) as Reach;
  if (e.length === 1 && isWord(e[0], 'true')) return 2;
  if (isWord(e[0], 'not') && e.length === 2 && isWord(e[1], 'false')) return 2;
  const sides = splitTop(e, (t) => isOp(t, '='));
  if (sides.length === 2) {
    const [a, b] = sides.map((s) => text(unwrap(s))) as [string, string];
    if (a && a === b) return 2; // 1 = 1, user_id = user_id
    if ([a, b].includes('auth . role ( )') && [a, b].includes('authenticated')) return 1;
    return 0;
  }
  const n = e.length;
  if (n > 3 && isWord(e[n - 3], 'is') && isWord(e[n - 2], 'not') && isWord(e[n - 1], 'null'))
    return /^auth \. (uid|jwt) \( \)$/.test(text(unwrap(e.slice(0, -3)))) ? 1 : 0;
  return 0;
}

function roleReach(roles: string[]): Reach {
  if (roles.includes('public') || roles.includes('anon')) return 2;
  return roles.includes('authenticated') ? 1 : 0;
}
const both = (condition: Token[] | null, roles: string[]): Reach => {
  const c = condition ? reach(condition) : 0;
  const r = roleReach(roles);
  // "signed in" asked of anon alone lets nobody in.
  if (c === 1 && !roles.includes('public') && !roles.includes('authenticated')) return 0;
  return Math.min(c, r) as Reach;
};

const applies = (p: Policy, c: Command) => p.command === 'all' || p.command === c;
const oldRow = (p: Policy) => p.using;
const newRow = (p: Policy) => p.check ?? p.using;

function namesUntil(c: Cursor, stop: (t: Token) => boolean): string[] {
  const out: string[] = [];
  while (c.next && !stop(c.next)) {
    if (c.next.t === 'word') out.push(c.next.v);
    c.i++;
  }
  return out;
}

/** The part after "on <table>" that create policy and alter policy share. */
function policyClauses(c: Cursor, p: Policy): void {
  while (c.next) {
    if (c.take('as')) {
      p.restrictive = isWord(c.next, 'restrictive');
      c.i++;
    } else if (c.take('for')) {
      if (c.next?.t === 'word') p.command = c.next.v as Policy['command'];
      c.i++;
    } else if (c.take('to')) p.roles = namesUntil(c, (t) => isWord(t, 'using', 'with'));
    else if (c.take('using')) p.using = c.group();
    else if (c.take('with', 'check')) p.check = c.group();
    else c.i++;
  }
}

class Schema {
  tables = new Map<string, Table>();
  views = new Map<string, View>();
  marks = new Map<string, Set<string>>();

  file(sql: string): void {
    const { tokens, comments } = tokenize(sql);
    for (const c of comments) {
      const m = /^vibelane:public-(read|insert)\s+(?:public\.)?"?([^\s"]+)"?/i.exec(c);
      if (m) {
        const name = m[2]!.toLowerCase();
        this.marks.set(name, (this.marks.get(name) ?? new Set()).add(m[1]!.toLowerCase()));
      }
    }
    for (const s of splitTop(tokens, (t) => isOp(t, ';'))) this.statement(s);
  }

  private statement(tokens: Token[]): void {
    const c = new Cursor(tokens);
    if (c.take('do')) {
      // do $$ begin create policy …; exception … end $$: read what is inside.
      const body = tokens.find((t) => t.t === 'str');
      if (!body) return;
      for (const s of splitTop(tokenize(body.v).tokens, (t) => isOp(t, ';'))) {
        const from = s.findIndex((t) => isWord(t, 'create', 'alter', 'drop', 'grant', 'revoke'));
        if (from >= 0) this.statement(s.slice(from));
      }
      return;
    }
    if (c.take('create')) this.create(c);
    else if (c.take('alter')) this.alter(c);
    else if (c.take('drop')) this.drop(c);
    else if (c.take('revoke')) this.grants(c, 'from', true);
    else if (c.take('grant')) this.grants(c, 'to', false);
  }

  private create(c: Cursor): void {
    if (c.take('or')) c.take('replace');
    if (c.take('policy')) {
      const name = c.next?.v ?? '';
      c.i++;
      if (!c.take('on')) return;
      const table = this.table(c);
      if (!table) return;
      const p: Policy = {
        name,
        restrictive: false,
        command: 'all',
        roles: ['public'],
        using: null,
        check: null,
      };
      policyClauses(c, p);
      table.policies.push(p);
      return;
    }
    const materialized = c.take('materialized');
    c.take('recursive');
    if (c.take('view')) {
      c.take('if', 'not', 'exists');
      const n = c.name();
      if (n?.schema !== 'public') return;
      const as = c.tokens.findIndex((t, i) => i >= c.i && isWord(t, 'as'));
      this.views.set(n.name, {
        text: c.tokens.slice(as + 1),
        invoker: !materialized && invokerOn(c.tokens.slice(c.i, as)),
        closedFor: new Set(),
      });
      return;
    }
    c.take('unlogged');
    if (!c.take('table')) return; // temporary tables are not in the API
    c.take('if', 'not', 'exists');
    const n = c.name();
    if (n?.schema !== 'public' || this.tables.has(n.name)) return;
    this.tables.set(n.name, { rls: false, owned: hasOwner(c.group() ?? []), policies: [] });
  }

  private alter(c: Cursor): void {
    if (c.take('policy')) {
      const name = c.next?.v;
      c.i++;
      if (!c.take('on')) return;
      const p = this.table(c)?.policies.find((x) => x.name === name);
      if (!p) return;
      if (c.take('rename', 'to')) p.name = c.next?.v ?? p.name;
      else policyClauses(c, p);
      return;
    }
    const view = c.take('view');
    if (!view && !c.take('table')) return;
    c.take('if', 'exists');
    c.take('only');
    const n = c.name();
    if (n?.schema !== 'public') return;
    const rest = c.tokens.slice(c.i);
    const v = this.views.get(n.name);
    if (v && rest.some((t) => isWord(t, 'security_invoker')))
      v.invoker = isWord(rest[0], 'set') && invokerOn(rest);
    const t = this.tables.get(n.name);
    if (!t) return;
    const words = text(rest);
    if (/\benable row level security\b/.test(words)) t.rls = true;
    if (/\bdisable row level security\b/.test(words)) t.rls = false;
    for (const part of splitTop(rest, (x) => isOp(x, ','))) {
      const a = new Cursor(part);
      if (a.take('add') && !isWord(a.next, 'constraint')) {
        a.take('column');
        a.take('if', 'not', 'exists');
        t.owned ||= hasOwner(part.slice(a.i));
      } else if (/^add constraint .* references auth \. users\b/.test(text(part))) t.owned = true;
    }
    if (isWord(rest[0], 'rename') && isWord(rest[1], 'to') && rest[2]) {
      this.tables.delete(n.name);
      this.tables.set(rest[2].v, t);
    }
  }

  private drop(c: Cursor): void {
    if (c.take('policy')) {
      c.take('if', 'exists');
      const name = c.next?.v;
      c.i++;
      if (!c.take('on')) return;
      const t = this.table(c);
      if (t) t.policies = t.policies.filter((p) => p.name !== name);
      return;
    }
    c.take('materialized');
    const from = c.take('table') ? this.tables : c.take('view') ? this.views : null;
    if (!from) return;
    c.take('if', 'exists');
    for (const part of splitTop(c.tokens.slice(c.i), (t) => isOp(t, ','))) {
      const n = new Cursor(part).name();
      if (n?.schema === 'public') from.delete(n.name);
    }
  }

  /** Only views need this: a view that nobody in the API may read is closed without security_invoker. */
  private grants(c: Cursor, word: 'from' | 'to', closes: boolean): void {
    const rights = namesUntil(c, (t) => isWord(t, 'on'));
    if (!rights.includes('all') && !rights.includes('select')) return;
    c.i++;
    const targets = namesUntil(c, (t) => isWord(t, word));
    c.i++;
    const roles = namesUntil(c, (t) => isWord(t, 'cascade', 'restrict', 'with'));
    const all = targets[0] === 'all' && targets.includes('tables');
    for (const [name, v] of this.views)
      if (all || targets.includes(name))
        for (const r of roles)
          if (closes) v.closedFor.add(r);
          else v.closedFor.delete(r);
  }

  private table(c: Cursor): Table | undefined {
    const n = c.name();
    return n?.schema === 'public' ? this.tables.get(n.name) : undefined;
  }

  result(): TableRls[] {
    const out: TableRls[] = [];
    for (const [name, t] of this.tables) {
      const marks = this.marks.get(name.toLowerCase()) ?? new Set();
      const r: TableRls = {
        table: name,
        kind: 'table',
        rls: t.rls,
        policies: t.policies.length,
        problems: [],
        notes: [],
        publicRead: marks.has('read'),
      };
      if (!t.rls)
        r.problems.push(
          pick(
            `${name}: RLS выключен — таблицу может читать и менять любой`,
            `${name}: RLS off, anyone can read and change it`,
          ),
        );
      else judge(name, t, marks, r);
      out.push(r);
    }
    for (const [name, v] of this.views) {
      const used = [...this.tables]
        .filter(([, t]) => t.rls && !openToRead(t))
        .map(([n]) => n)
        .filter((n) => v.text.some((t) => t.t === 'word' && t.v === n));
      const marked = this.marks.get(name.toLowerCase())?.has('read') ?? false;
      const closed = v.closedFor.has('anon') && v.closedFor.has('authenticated');
      const r: TableRls = {
        table: name,
        kind: 'view',
        rls: v.invoker,
        policies: 0,
        problems: [],
        notes: [],
        publicRead: marked,
      };
      if (used.length && !v.invoker && !closed)
        (marked ? r.notes : r.problems).push(
          pick(
            `${name}: представление (view) обходит правила таблиц ${used.join(', ')}, через него видны чужие строки${marked ? ' (помечено публичным)' : ''}`,
            `${name}: a view that skips the policies of ${used.join(', ')}, so it shows rows of other people${marked ? ' (marked public)' : ''}`,
          ),
        );
      out.push(r);
    }
    return out;
  }
}

function invokerOn(tokens: Token[]): boolean {
  const i = tokens.findIndex((t) => isWord(t, 'security_invoker'));
  if (i < 0) return false;
  return !isOp(tokens[i + 1], '=') || ['true', 'on', '1', 'yes'].includes(tokens[i + 2]?.v ?? '');
}

/** An always-true policy is harmless when a restrictive one narrows the same action for everyone. */
function narrowed(t: Table, c: Command, side: (p: Policy) => Token[] | null): boolean {
  return t.policies.some(
    (p) => p.restrictive && applies(p, c) && roleReach(p.roles) === 2 && reach(side(p) ?? []) === 0,
  );
}
const openToRead = (t: Table) =>
  !narrowed(t, 'select', oldRow) &&
  t.policies.some((p) => !p.restrictive && applies(p, 'select') && both(p.using, p.roles) === 2);

const VERB: Record<Command, { ru: string; en: string }> = {
  select: { ru: 'читать', en: 'read' },
  insert: { ru: 'добавлять', en: 'add' },
  update: { ru: 'менять', en: 'change' },
  delete: { ru: 'удалять', en: 'delete' },
};
function list(cs: Command[], lang: 'ru' | 'en'): string {
  const v = cs.map((c) => VERB[c][lang]);
  const and = lang === 'ru' ? ' и ' : ' and ';
  return v.length > 1 ? `${v.slice(0, -1).join(', ')}${and}${v.at(-1)}` : v[0]!;
}

function judge(name: string, t: Table, marks: Set<string>, r: TableRls): void {
  for (const p of t.policies) {
    if (p.restrictive) continue;
    const bad: Command[][] = [[], [], []];
    const fine: Command[][] = [[], [], []];
    let marked = false;
    for (const c of COMMANDS) {
      if (!applies(p, c)) continue;
      const side = c === 'insert' ? newRow : oldRow;
      const who = both(side(p), p.roles);
      if (!who || narrowed(t, c, side)) continue;
      const isMarked = marks.has(c === 'select' ? 'read' : c);
      // Changing and deleting by strangers is never "by design"; the rest depends on whose rows they are.
      const allowed = t.owned ? isMarked : c === 'select' || c === 'insert' || who === 1;
      if (allowed) marked ||= isMarked;
      (allowed ? fine : bad)[who]!.push(c);
    }
    for (const who of [2, 1] as const) {
      const ru = who === 2 ? 'любому' : 'любому вошедшему';
      const en = who === 2 ? 'anyone' : 'anyone signed in';
      if (bad[who]!.length)
        r.problems.push(
          pick(
            `${name}: правило «${p.name}» разрешает ${ru} ${list(bad[who]!, 'ru')} любую строку`,
            `${name}: policy "${p.name}" lets ${en} ${list(bad[who]!, 'en')} any row`,
          ),
        );
      if (fine[who]!.length)
        r.notes.push(
          pick(
            `${name}: открыто намеренно, ${ru} можно ${list(fine[who]!, 'ru')} любую строку (правило «${p.name}»${marked ? ', помечено публичным' : ''}). Личных данных здесь быть не должно`,
            `${name}: open on purpose, ${en} can ${list(fine[who]!, 'en')} any row (policy "${p.name}"${marked ? ', marked public' : ''}). Keep private data out of it`,
          ),
        );
    }
    if (
      t.owned &&
      applies(p, 'update') &&
      p.check &&
      both(p.check, p.roles) &&
      !both(p.using, p.roles) &&
      !narrowed(t, 'update', newRow)
    )
      r.problems.push(
        pick(
          `${name}: правило «${p.name}» позволяет отдать свою строку другому человеку (with check всегда истинно)`,
          `${name}: policy "${p.name}" lets a person give their row to someone else (with check is always true)`,
        ),
      );
  }
}

/** Reads migrations in order and returns every table and view of the public schema. */
export function readPolicies(files: string[]): TableRls[] {
  const s = new Schema();
  for (const sql of files) s.file(sql);
  return s.result();
}
