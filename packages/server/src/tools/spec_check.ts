import * as z from 'zod/v4';
import { resolveFileInside } from '../paths.js';
import { readSpec } from '../spec.js';
import { reviewSpec } from '../spec-review.js';
import { defineTool } from '../tool.js';

const output = z.object({
  status: z.enum(['ready', 'needs_work', 'missing']),
  sections: z.array(z.string()),
  missing: z.array(z.string()),
  issues: z.array(z.string()),
  questions: z.array(z.string()),
  criteria: z.number(),
  next_step: z.string(),
});

export const specCheckTool = defineTool({
  name: 'spec_check',
  title: 'Spec check',
  description:
    'Check SPEC.md for goal, users, acceptance criteria and definition of done; returns gaps and questions for the person.',
  input: z.object({ path: z.string().optional().describe('Default SPEC.md') }),
  output,
  readOnly: true,
  async run(args, { root }) {
    const rel = args.path ?? 'SPEC.md';
    const file = resolveFileInside(root, rel);
    return reviewSpec(readSpec(file), rel);
  },
  summarize: (o) =>
    `${o.status.toUpperCase()}: ${o.criteria} criteria, ${o.missing.length} missing, ${o.issues.length} issues. ${o.next_step}`,
});
