import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

/** A server that offers exactly these tools and checks nothing. */
export function rawServer(tools: any[], call: (name: string, args: any) => any = () => ({ content: [{ type: 'text', text: 'ok' }] }), instructions?: string) {
  const server = new Server({ name: 'raw', version: '1' }, { capabilities: { tools: {} }, ...(instructions ? { instructions } : {}) });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => call(params.name, params.arguments));
  return server;
}

export const tool = (name: string, extra: object = {}) => ({
  name,
  description: 'Does something useful',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  ...extra,
});
