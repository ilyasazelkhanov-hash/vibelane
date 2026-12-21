// Playwright and axe-core are not dependencies of vibelane. They are found in the project, or
// downloaded on demand (with the person's consent) into ~/.vibelane/tools, pinned and unmodified.
// Playwright: Apache-2.0. axe-core: MPL-2.0, allowed only this way (owner decision 2026-12-20).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { run } from '../exec.js';
import { tail } from '../redact.js';

export const PLAYWRIGHT = 'playwright@1.66.1';
export const AXE = 'axe-core@4.14.1';

export function toolsDir(): string {
  return process.env.VIBELANE_TOOLS_DIR || join(homedir(), '.vibelane', 'tools');
}

function resolveFrom(base: string, id: string): string | null {
  if (!existsSync(join(base, 'node_modules'))) return null;
  try {
    return createRequire(join(base, 'package.json')).resolve(id);
  } catch {
    return null;
  }
}

export function findBrowserTools(root: string): { playwright: string; axe: string } | null {
  for (const base of [root, toolsDir()]) {
    const playwright = resolveFrom(base, 'playwright');
    const axe = resolveFrom(base, 'axe-core/axe.min.js');
    if (playwright && axe) return { playwright, axe };
  }
  return null;
}

/** Downloads Playwright, axe-core and Chromium into the tools folder. A few hundred MB. */
export async function installBrowserTools(): Promise<{ ok: boolean; log: string }> {
  const dir = toolsDir();
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, 'package.json')))
    writeFileSync(
      join(dir, 'package.json'),
      '{ "private": true, "description": "vibelane on-demand tools" }\n',
    );
  const opts = { cwd: dir, timeoutMs: 15 * 60_000 };
  const npm = await run(
    'npm',
    ['install', '--no-audit', '--no-fund', '--ignore-scripts', PLAYWRIGHT, AXE],
    opts,
  );
  if (npm.exitCode !== 0) return { ok: false, log: tail(`${npm.stdout}\n${npm.stderr}`) };
  const browser = await run('npx', ['--no-install', 'playwright', 'install', 'chromium'], opts);
  return {
    ok: browser.exitCode === 0,
    log: tail(`${browser.stdout}\n${browser.stderr}`, 10),
  };
}

// The few Playwright calls we use, typed by hand (Playwright is not a compile-time dependency).
interface Page {
  on(event: 'console', fn: (m: { type(): string; text(): string }) => void): void;
  on(event: 'pageerror', fn: (e: Error) => void): void;
  on(
    event: 'requestfailed',
    fn: (r: { url(): string; failure(): { errorText: string } | null }) => void,
  ): void;
  goto(
    url: string,
    o: { waitUntil: 'load'; timeout: number },
  ): Promise<{ status(): number } | null>;
  waitForLoadState(s: 'networkidle', o: { timeout: number }): Promise<void>;
  addScriptTag(o: { path: string }): Promise<unknown>;
  evaluate<T>(script: string): Promise<T>;
  screenshot(o: { path: string; fullPage: boolean }): Promise<unknown>;
  title(): Promise<string>;
}
interface Browser {
  newContext(o: {
    viewport: { width: number; height: number };
    isMobile?: boolean;
  }): Promise<{ newPage(): Promise<Page> }>;
  close(): Promise<void>;
}
interface Chromium {
  launch(o: { headless: boolean }): Promise<Browser>;
}

export interface PageReport {
  http_status: number | null;
  title: string;
  console_errors: string[];
  accessibility: { id: string; impact: string; help: string; nodes: number; target: string }[];
}

export class BrowserMissing extends Error {}

export async function checkPage(
  tools: { playwright: string; axe: string },
  url: string,
  mobile: boolean,
  screenshotPath: string,
): Promise<PageReport> {
  const mod = (await import(pathToFileURL(tools.playwright).href)) as {
    chromium?: Chromium;
    default?: { chromium: Chromium };
  };
  const chromium = mod.chromium ?? mod.default?.chromium;
  if (!chromium) throw new Error('Playwright did not load');
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Executable doesn't exist|playwright install/i.test(msg)) throw new BrowserMissing(msg);
    throw e;
  }
  try {
    const context = await browser.newContext(
      mobile
        ? { viewport: { width: 390, height: 844 }, isMobile: true }
        : { viewport: { width: 1280, height: 800 } },
    );
    const page = await context.newPage();
    const errors: string[] = [];
    const add = (s: string) => {
      if (errors.length < 20) errors.push(s.slice(0, 300));
    };
    page.on('console', (m) => {
      if (m.type() === 'error') add(m.text());
    });
    page.on('pageerror', (e) => add(e.message));
    page.on('requestfailed', (r) =>
      add(`request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`),
    );
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    await page.addScriptTag({ path: tools.axe });
    const accessibility = await page.evaluate<PageReport['accessibility']>(
      `(async () => {
        const r = await window.axe.run(document, { resultTypes: ['violations'] });
        return r.violations.map((v) => ({
          id: v.id, impact: v.impact || 'unknown', help: v.help, nodes: v.nodes.length,
          target: (v.nodes[0] && v.nodes[0].target || []).join(' ').slice(0, 120),
        }));
      })()`,
    );
    await page.screenshot({ path: screenshotPath, fullPage: true });
    return {
      http_status: resp?.status() ?? null,
      title: await page.title(),
      console_errors: errors,
      accessibility,
    };
  } finally {
    await browser.close();
  }
}
