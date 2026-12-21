// Test only: Node has no `cloudflare:workers` module, so give the OAuth library the one class it imports.
import { register } from 'node:module';

const shim =
  'data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
register(
  `data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) { return s === 'cloudflare:workers' ? { url: ${JSON.stringify(shim)}, shortCircuit: true } : next(s, c); }`)}`,
);
// The flag that turns on client ID metadata documents on Workers.
globalThis.Cloudflare = { compatibilityFlags: { global_fetch_strictly_public: true } };
