import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { assertOnline } from './net.js';

export interface RemoteTool {
  name: string;
  properties: string[];
}

export interface RemoteMcp {
  listTools(): Promise<RemoteTool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<string>;
  close(): Promise<void>;
}

export type RemoteMcpConnector = (url: string, timeoutMs: number) => Promise<RemoteMcp>;

/** Connects to a fixed, public remote MCP server (DeepWiki, GitMCP). Text it returns is untrusted. */
export const connectRemoteMcp: RemoteMcpConnector = async (url, timeoutMs) => {
  assertOnline();
  const client = new Client({ name: 'vibelane', version: '0.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url));
  await client.connect(transport, { timeout: timeoutMs });
  return {
    async listTools() {
      const { tools } = await client.listTools(undefined, { timeout: timeoutMs });
      return tools.map((t) => ({
        name: t.name,
        properties: Object.keys((t.inputSchema as { properties?: object }).properties ?? {}),
      }));
    },
    async callTool(name, args) {
      const r = await client.callTool({ name, arguments: args }, { timeout: timeoutMs });
      if (r.isError) throw new Error(`remote tool ${name} failed`);
      const blocks = (r.content ?? []) as { type: string; text?: string }[];
      return blocks
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join('\n');
    },
    close: () => client.close(),
  };
};
