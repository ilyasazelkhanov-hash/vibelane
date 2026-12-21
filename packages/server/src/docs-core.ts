// Finding a library's docs without the file system: shared by docs_lookup and the Cloudflare Worker.
import { VibeError } from './errors.js';
import type { Fetcher } from './net.js';

export interface FetchDeps {
  fetcher: Fetcher;
  timeoutMs: number;
}

const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const REPO = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

export interface Resolved {
  npm?: string;
  repo?: string;
  site?: string;
}

export function repoFromUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const m = /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/#?]|$)/.exec(raw);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

export async function resolveLibrary(library: string, deps: FetchDeps): Promise<Resolved> {
  const lib = library.trim();
  if (/^https:\/\//i.test(lib)) return { site: lib, repo: repoFromUrl(lib) };
  const repo = REPO.exec(lib);
  if (repo && !lib.startsWith('@')) return { repo: lib };
  if (!NPM_NAME.test(lib.toLowerCase()))
    throw VibeError.of('bad_library', 'docsNotFound', 'docsNotFoundFix', { library: lib });
  const name = lib.toLowerCase();
  const res = await deps.fetcher(`https://registry.npmjs.org/${name.replace('/', '%2F')}/latest`, {
    timeoutMs: deps.timeoutMs,
  });
  if (res.status !== 200) return { npm: name };
  const meta = JSON.parse(res.text) as {
    homepage?: string;
    repository?: string | { url?: string };
  };
  const repoUrl = typeof meta.repository === 'string' ? meta.repository : meta.repository?.url;
  const homepage =
    meta.homepage && /^https:\/\//.test(meta.homepage) && !/github\.com/.test(meta.homepage)
      ? meta.homepage
      : undefined;
  return { npm: name, site: homepage, repo: repoFromUrl(repoUrl) ?? repoFromUrl(meta.homepage) };
}

/** Keeps the part of a long text that mentions the topic, within max characters. */
export function focus(
  text: string,
  topic: string | undefined,
  max: number,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  if (topic) {
    const terms = topic
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 2);
    const lines = text.split('\n');
    const keep = new Set<number>();
    lines.forEach((line, i) => {
      if (terms.some((w) => line.toLowerCase().includes(w)))
        for (let j = Math.max(0, i - 2); j <= i + 4; j++) keep.add(j);
    });
    if (keep.size) {
      const picked = [...keep]
        .sort((a, b) => a - b)
        .map((i) => lines[i])
        .join('\n');
      return { text: picked.slice(0, max), truncated: true };
    }
  }
  return { text: text.slice(0, max), truncated: true };
}
