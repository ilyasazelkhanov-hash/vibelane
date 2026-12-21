import { resolve } from 'node:path';
import { VibeError } from '../errors.js';
import { VERSION } from '../version.js';
import { connect } from './connect.js';
import { doctor } from './doctor.js';
import { parseArgs } from './io.js';
import { m, setLang } from './messages.js';
import { scan } from './scan.js';
import { people, serve } from './team.js';
import { PLATFORMS, setup, uninstall } from './setup.js';

export const COMMANDS = [
  'setup',
  'doctor',
  'connect',
  'scan',
  'uninstall',
  'serve',
  'people',
] as const;

export async function runCli(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  setLang(args.flags.lang);
  const [cmd, target] = args._;
  const dir = resolve(typeof args.flags.dir === 'string' ? args.flags.dir : process.cwd());
  const yes = args.flags.yes === true;
  try {
    switch (cmd) {
      case 'setup': {
        const p =
          typeof args.flags.platform === 'string' ? args.flags.platform.split(',') : [...PLATFORMS];
        return await setup({
          dir,
          yes,
          platforms: PLATFORMS.filter((x) => p.includes(x) || p.includes('all')),
        });
      }
      case 'uninstall':
        return await uninstall({ dir, yes });
      case 'doctor':
        return await doctor({ dir });
      case 'scan':
        return await scan({ dir });
      case 'connect':
        return await connect(target, {
          dir,
          write: args.flags.write === true,
          scope:
            args.flags.scope === 'user' || args.flags.scope === 'project'
              ? args.flags.scope
              : undefined,
          url: typeof args.flags.url === 'string' ? args.flags.url : undefined,
          local: args.flags.local === true,
          profiles:
            typeof args.flags.profile === 'string'
              ? args.flags.profile
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
              : undefined,
          project: typeof args.flags.project === 'string' ? args.flags.project : undefined,
        });
      case 'serve':
        return await serve(args.flags);
      case 'people':
        return await people(args._.slice(1), args.flags);
      case 'help':
        console.log(m('help', { version: VERSION }));
        return 0;
      default:
        console.error(m('unknownCommand', { cmd: cmd ?? '' }));
        return 1;
    }
  } catch (e) {
    if (e instanceof VibeError) {
      console.error(`${e.message}\n${e.fix}`);
      return 1;
    }
    throw e;
  }
}
