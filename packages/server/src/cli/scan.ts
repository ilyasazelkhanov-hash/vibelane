import { SCAN_SECTIONS, makeSecurityScanTool } from '../tools/security_scan.js';
import { m } from './messages.js';

export async function scan(o: { dir: string; log?: (s: string) => void }): Promise<number> {
  const log = o.log ?? console.log;
  log(m('scanTitle', { dir: o.dir }));
  const tool = makeSecurityScanTool();
  const out = await tool.run({}, { root: o.dir });
  log(tool.summarize(out));
  for (const k of SCAN_SECTIONS) {
    const part = out.parts[k];
    if (!part || (!part.items.length && part.status !== 'error')) continue;
    log(`${k}:`);
    for (const item of part.items) log(`  ${item}`);
    if (part.status === 'error' && part.note) log(`  ${part.note}`);
  }
  return out.verdict === 'blocked' ? 1 : 0;
}
