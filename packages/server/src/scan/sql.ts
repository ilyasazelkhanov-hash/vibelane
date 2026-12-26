// A small SQL reader for migrations: enough to split statements and look at policies. It knows
// comments, strings, quoted names and $$ bodies, so text inside them is never taken for a statement.

export interface Token {
  /** word: a name or keyword (lower case unless quoted); str: a string or a $$ body; op: the rest. */
  t: 'word' | 'str' | 'num' | 'op';
  v: string;
  quoted?: boolean;
}

const OP = /^(::|<>|!=|>=|<=|->>|->|#>>|#>|\|\||&&|@>|<@|.)/s;

export function tokenize(sql: string): { tokens: Token[]; comments: string[] } {
  const tokens: Token[] = [];
  const comments: string[] = [];
  let i = 0;
  /** Index just after the closing quote; doubled quotes stay inside. */
  const closing = (from: number, q: string, backslash = false): number => {
    let j = from;
    while (j < sql.length) {
      if (backslash && sql[j] === '\\') j += 2;
      else if (sql[j] !== q) j++;
      else if (sql[j + 1] === q) j += 2;
      else return j + 1;
    }
    return sql.length;
  };
  while (i < sql.length) {
    const c = sql[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\n', i);
      const stop = end < 0 ? sql.length : end;
      comments.push(sql.slice(i + 2, stop).trim());
      i = stop;
    } else if (sql.startsWith('/*', i)) {
      let depth = 1;
      let j = i + 2;
      while (j < sql.length && depth) {
        if (sql.startsWith('/*', j)) (depth++, (j += 2));
        else if (sql.startsWith('*/', j)) (depth--, (j += 2));
        else j++;
      }
      i = j;
    } else if (c === "'") {
      const j = closing(i + 1, "'");
      tokens.push({ t: 'str', v: sql.slice(i + 1, j - 1).replaceAll("''", "'") });
      i = j;
    } else if (/^e'/i.test(sql.slice(i, i + 2))) {
      const j = closing(i + 2, "'", true);
      tokens.push({ t: 'str', v: sql.slice(i + 2, j - 1) });
      i = j;
    } else if (c === '"') {
      const j = closing(i + 1, '"');
      tokens.push({ t: 'word', v: sql.slice(i + 1, j - 1).replaceAll('""', '"'), quoted: true });
      i = j;
    } else if (c === '$' && /^\$(?:[A-Za-z_]\w*)?\$/.test(sql.slice(i, i + 70))) {
      const tag = /^\$(?:[A-Za-z_]\w*)?\$/.exec(sql.slice(i, i + 70))![0];
      const end = sql.indexOf(tag, i + tag.length);
      const stop = end < 0 ? sql.length : end;
      tokens.push({ t: 'str', v: sql.slice(i + tag.length, stop) });
      i = Math.min(stop + tag.length, sql.length);
    } else if (/[A-Za-z_\u0080-\uffff]/.test(c)) {
      const v = /^[\w$\u0080-\uffff]+/.exec(sql.slice(i, i + 300))![0];
      tokens.push({ t: 'word', v: v.toLowerCase() });
      i += v.length;
    } else if (/\d/.test(c)) {
      const v = /^[\d.]+/.exec(sql.slice(i, i + 100))![0];
      tokens.push({ t: 'num', v });
      i += v.length;
    } else {
      const v = OP.exec(sql.slice(i, i + 3))![0];
      tokens.push({ t: 'op', v });
      i += v.length;
    }
  }
  return { tokens, comments };
}

/** Splits tokens at a separator that is not inside brackets. */
export function splitTop(tokens: Token[], isSeparator: (t: Token) => boolean): Token[][] {
  const out: Token[][] = [[]];
  let depth = 0;
  for (const t of tokens) {
    if (t.t === 'op' && (t.v === '(' || t.v === '[')) depth++;
    if (t.t === 'op' && (t.v === ')' || t.v === ']')) depth--;
    if (depth <= 0 && isSeparator(t)) {
      out.push([]);
      depth = 0;
    } else out.at(-1)!.push(t);
  }
  return out;
}

export const isOp = (t: Token | undefined, v: string) => t?.t === 'op' && t.v === v;
export const isWord = (t: Token | undefined, ...v: string[]) =>
  t?.t === 'word' && !t.quoted && v.includes(t.v);

/** Walks over the tokens of one statement. */
export class Cursor {
  i = 0;
  constructor(readonly tokens: Token[]) {}
  get next(): Token | undefined {
    return this.tokens[this.i];
  }
  /** Takes these words when they come next, in this order. */
  take(...words: string[]): boolean {
    if (!words.every((w, k) => isWord(this.tokens[this.i + k], w))) return false;
    this.i += words.length;
    return true;
  }
  /** name or schema.name; null when there is none. */
  name(): { schema: string; name: string } | null {
    const a = this.next;
    if (a?.t !== 'word') return null;
    this.i++;
    if (!isOp(this.next, '.')) return { schema: 'public', name: a.v };
    const b = this.tokens[this.i + 1];
    if (b?.t !== 'word') return null;
    this.i += 2;
    return { schema: a.v, name: b.v };
  }
  /** The tokens inside the next ( … ); an unclosed bracket runs to the end. */
  group(): Token[] | null {
    if (!isOp(this.next, '(')) return null;
    let depth = 0;
    const from = this.i + 1;
    for (; this.i < this.tokens.length; this.i++) {
      if (isOp(this.next, '(')) depth++;
      else if (isOp(this.next, ')') && --depth === 0) return this.tokens.slice(from, this.i++);
    }
    return this.tokens.slice(from);
  }
}
