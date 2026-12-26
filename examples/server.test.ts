// Run with: npx vitest run examples
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { audit, connect, probe, type TestClient } from '../src/index.js';
import '../src/matchers.js';

const server = new McpServer({ name: 'tea-shop', version: '1.0.0' });
server.registerTool(
  'search',
  { description: 'Find teas by name', inputSchema: { query: z.string().min(1).describe('Part of the name') }, annotations: { readOnlyHint: true } },
  async ({ query }) => ({ content: [{ type: 'text', text: JSON.stringify(['Green tea', 'Masala chai'].filter((t) => t.toLowerCase().includes(query))) }] }),
);

let rig: TestClient;
beforeAll(async () => void (rig = await connect(server)));
afterAll(() => rig.close());

test('finds teas', async () => {
  expect((await rig.call('search', { query: 'chai' })).data).toEqual(['Masala chai']);
  expect(await rig.call('search', { query: '' })).toFailWith(/too small/i);
});

test('is safe, clear and strict', async () => {
  expect(await audit(rig)).toHaveNoIssues('warning');
  expect(await probe(rig)).toHaveNoIssues('warning');
});
