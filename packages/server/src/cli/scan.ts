import { makeSecurityScanTool } from '../tools/security_scan.js';
import { m } from './messages.js';

export async function scan(o: { dir: string; log?: (s: string) => void }): Promise<number> {
  const log = o.log ?? console.log;
  log(m('scanTitle', { dir: o.dir }));
  const tool = makeSecurityScanTool();
  const out = await tool.run({}, { root: o.dir });
  log(tool.summarize(out));
  for (const f of out.secrets?.findings ?? [])
    log(`  ${f.severity.padEnd(6)} ${f.file}:${f.line}  ${f.rule}  ${f.preview}`);
  for (const item of out.dependencies?.items ?? []) log(`  ${item}`);
  if (out.dependencies?.note) log(`  ${out.dependencies.note}`);
  return out.verdict === 'blocked' ? 1 : 0;
}
