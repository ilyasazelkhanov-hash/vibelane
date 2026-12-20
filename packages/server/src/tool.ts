import type { McpServer, StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import type * as z from 'zod/v4';
import { VibeError } from './errors.js';
import { updateState } from './hooks/state.js';
import { t } from './i18n.js';

export interface ToolContext {
  root: string;
}

export interface ToolDef<I extends z.ZodObject, O extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: I;
  output: O;
  readOnly: boolean;
  destructive?: boolean;
  openWorld?: boolean;
  run: (args: z.infer<NoInfer<I>>, ctx: ToolContext) => Promise<z.infer<NoInfer<O>>>;
  /** One short human line that sums up the result (shown as the text content). */
  summarize: (out: z.infer<NoInfer<O>>) => string;
}

export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(
  def: ToolDef<I, O>,
): ToolDef<I, O> {
  return def;
}

/**
 * Same schema, without the `$schema` line in its JSON Schema. MCP already treats JSON Schema
 * 2020-12 as the default, and the line costs about 13 tokens per schema in the agent's context.
 */
export function lean<S extends z.ZodType>(
  schema: S,
): StandardSchemaWithJSON<z.input<S>, z.output<S>> {
  const std = schema['~standard'] as unknown as StandardSchemaWithJSON<
    z.input<S>,
    z.output<S>
  >['~standard'];
  const strip = (j: Record<string, unknown>) => {
    const { $schema: _drop, ...rest } = j;
    void _drop;
    return rest;
  };
  return {
    '~standard': {
      version: std.version,
      vendor: std.vendor,
      validate: (value: unknown) => std.validate(value),
      jsonSchema: {
        input: (o) => strip(std.jsonSchema.input(o)),
        output: (o) => strip(std.jsonSchema.output(o)),
      },
    },
  };
}

/** Turns any thrown error into a clear tool error: what happened and the next step. */
export function toErrorResult(err: unknown) {
  const e =
    err instanceof VibeError
      ? err
      : new VibeError(
          'internal_error',
          t('internal', { detail: err instanceof Error ? err.message : String(err) }),
          t('internalFix'),
        );
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: `${e.message}\n${e.fix}` }],
    structuredContent: { error: { code: e.code, message: e.message, next_step: e.fix } },
  };
}

/** A tool of any input/output shape, for lists of tools. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyToolDef = ToolDef<any, any>;

export function register(server: McpServer, def: AnyToolDef, getContext: () => ToolContext): void {
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      inputSchema: lean(def.input),
      outputSchema: lean(def.output),
      annotations: {
        readOnlyHint: def.readOnly,
        destructiveHint: def.destructive ?? false,
        idempotentHint: def.readOnly,
        openWorldHint: def.openWorld ?? false,
      },
    },
    async (args: unknown) => {
      try {
        const ctx = getContext();
        const out = await def.run(args, ctx);
        updateState(ctx.root, (s) => ({ ...s, serverSeenAt: Date.now() }));
        // Text = short summary + the same data as JSON, for clients that only read text.
        const text = `${def.summarize(out)}\n\n${JSON.stringify(out)}`;
        return { content: [{ type: 'text' as const, text }], structuredContent: out };
      } catch (err) {
        return toErrorResult(err);
      }
    },
  );
}
