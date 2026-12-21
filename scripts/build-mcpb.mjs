// Builds the MCPB bundle for Claude Desktop: mcpb/manifest.json plus the npm package and its production
// dependencies under server/. Needs a built package (npm run build). Writes build/vibelane-<version>.mcpb.
// Usage: node scripts/build-mcpb.mjs [--no-pack]
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const out = join(root, 'build');
const stage = join(out, 'mcpb');
const MCPB = '@anthropic-ai/mcpb@2.1.2';
// No shell anywhere. On Windows npm and npx are .cmd files, so run their JS entry with node instead
// (it sits next to node.exe); elsewhere they are plain executables.
const win = process.platform === 'win32';
const npmCli = (name) =>
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', `${name}-cli.js`);
const run = (cmd, args, cwd = root) =>
  win
    ? execFileSync(process.execPath, [npmCli(cmd), ...args], { cwd, stdio: 'inherit' })
    : execFileSync(cmd, args, { cwd, stdio: 'inherit' });

const { version } = JSON.parse(readFileSync(join(root, 'packages/server/package.json'), 'utf8'));
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, 'server'), { recursive: true });

// The same files npm publishes, so the bundle matches the npm package.
run('npm', ['pack', '-w', 'packages/server', '--pack-destination', out, '--silent']);
const tgz = readdirSync(out).find((f) => f === `vibelane-${version}.tgz`);
if (!tgz) throw new Error(`npm pack did not produce vibelane-${version}.tgz`);
// Relative paths: GNU tar reads "C:\\..." as a remote host.
execFileSync('tar', ['-xzf', `../${tgz}`, '-C', 'server', '--strip-components=1'], {
  cwd: stage,
  stdio: 'inherit',
});
run(
  'npm',
  ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock'],
  join(stage, 'server'),
);
cpSync(join(root, 'mcpb/manifest.json'), join(stage, 'manifest.json'));
cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE'));

run('npx', ['-y', MCPB, 'validate', join(stage, 'manifest.json')]);
if (!process.argv.includes('--no-pack')) {
  const file = join(out, `vibelane-${version}.mcpb`);
  run('npx', ['-y', MCPB, 'pack', stage, file]);
  console.log(`MCPB bundle: ${file}`);
}
