// Copies every SUPABASE_ setting into the site, the secret key too.
import { cpSync, rmSync, writeFileSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
cpSync('src', 'dist', { recursive: true });
const settings = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => name.startsWith('SUPABASE_')),
);
writeFileSync('dist/config.js', `export const settings = ${JSON.stringify(settings)};\n`);
