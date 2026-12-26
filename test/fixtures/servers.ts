import { McpServer as V1Server } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpServer as V2Server } from '@modelcontextprotocol/server';
import { z } from 'zod';

const reply = (text: string) => ({ content: [{ type: 'text' as const, text }] });

/** A well-made server, built with either SDK version. */
export function goodServer(version: 1 | 2) {
  const info = [{ name: 'shop', version: '1.0.0' }, { capabilities: { logging: {} } }] as const;
  const shape = {
    query: z.string().min(1).max(50).describe('Words to look for'),
    limit: z.number().int().min(1).max(10).default(5).describe('Most results to return'),
    sort: z.enum(['price', 'name']).optional().describe('Result order'),
  };
  const config = { description: 'Find products by name', annotations: { readOnlyHint: true } };
  const search = async ({ query, limit }: { query: string; limit: number }) => ({ ...reply(JSON.stringify({ query, limit })), structuredContent: { query, limit } });
  const remove = { description: 'Delete a product for good', annotations: { destructiveHint: true } };

  if (version === 1) {
    const server = new V1Server(...info);
    server.registerTool('search', { ...config, inputSchema: shape }, search);
    server.registerTool('delete_product', { ...remove, inputSchema: { id: z.string().describe('Product id') } }, async ({ id }) => {
      if (id === 'missing') throw new Error('No such product');
      return reply('deleted');
    });
    server.registerResource('about', 'shop://about', { description: 'About the shop' }, async (uri) => ({ contents: [{ uri: uri.href, text: 'We sell tea' }] }));
    server.registerPrompt('review', { description: 'Review a product', argsSchema: { product: z.string() } }, ({ product }) => ({
      messages: [{ role: 'user', content: { type: 'text', text: `Review ${product}` } }],
    }));
    return server;
  }
  const server = new V2Server(...info);
  server.registerTool('search', { ...config, inputSchema: z.object(shape) }, search);
  server.registerTool('delete_product', { ...remove, inputSchema: z.object({ id: z.string().describe('Product id') }) }, async ({ id }) => {
    if (id === 'missing') throw new Error('No such product');
    return reply('deleted');
  });
  server.registerResource('about', 'shop://about', { description: 'About the shop' }, async (uri) => ({ contents: [{ uri: uri.href, text: 'We sell tea' }] }));
  server.registerPrompt('review', { description: 'Review a product', argsSchema: z.object({ product: z.string() }) }, ({ product }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: `Review ${product}` } }],
  }));
  return server;
}
