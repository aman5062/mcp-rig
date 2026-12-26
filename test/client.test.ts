import { McpServer as V1Server } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { connect, type TestClient } from '../src/index.js';
import '../src/matchers.js';
import { goodServer } from './fixtures/servers.js';

const open: TestClient[] = [];
const use = async (...args: Parameters<typeof connect>) => {
  const rig = await connect(...args);
  open.push(rig);
  return rig;
};
afterEach(async () => {
  await Promise.all(open.splice(0).map((rig) => rig.close()));
});

describe.each([
  ['SDK v1 server', () => goodServer(1)],
  ['SDK v2 server', () => goodServer(2)],
  ['SDK v2 web handler', () => createMcpHandler(() => goodServer(2) as any)],
])('%s', (_name, target) => {
  it('lists and calls tools', async () => {
    const rig = await use(target() as any);
    await expect(rig).toHaveTool('search');
    await expect(rig).not.toHaveTool('missing');
    const reply = await rig.call('search', { query: 'tea' });
    expect(reply).toSucceed();
    expect(reply.data).toEqual({ query: 'tea', limit: 5 });
  });

  it('reports failures as replies', async () => {
    const rig = await use(target() as any);
    expect(await rig.call('delete_product', { id: 'missing' })).toFailWith('No such product');
    expect(await rig.call('search', { query: 1 })).toFailWith(/expected string/i);
  });

  it('reads resources and prompts', async () => {
    const rig = await use(target() as any);
    expect(await rig.read('shop://about')).toBe('We sell tea');
    expect((await rig.prompts()).map((p) => p.name)).toEqual(['review']);
    expect((await rig.prompt('review', { product: 'chai' })).messages[0]!.content).toMatchObject({ text: 'Review chai' });
  });
});

it('plays the model and the user', async () => {
  const server = new V1Server({ name: 'asks', version: '1' }, { capabilities: { logging: {} } });
  server.registerTool('plan', { description: 'Plan a trip', inputSchema: {} }, async () => {
    const answer = await server.server.elicitInput({ message: 'Where to?', requestedSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } });
    const city = answer.action === 'accept' ? answer.content!.city : 'nowhere';
    const idea = await server.server.createMessage({ messages: [{ role: 'user', content: { type: 'text', text: `Ideas for ${city}` } }], maxTokens: 10 });
    await server.sendLoggingMessage({ level: 'info', data: `planned ${city}` });
    return { content: [{ type: 'text', text: (idea.content as any).text }] };
  });
  let asked = '';
  const rig = await use(server, {
    onElicit: ({ message }) => ((asked = message), { city: 'Ranchi' }),
    onSample: ({ messages }) => `Reply to: ${(messages[0]!.content as any).text}`,
  });
  expect((await rig.call('plan')).text).toBe('Reply to: Ideas for Ranchi');
  expect(asked).toBe('Where to?');
  expect(rig.logs).toEqual([{ level: 'info', data: 'planned Ranchi' }]);
});

it('starts a program, and explains why it failed to start', async () => {
  const command = { command: process.execPath, args: [fileURLToPath(new URL('./fixtures/stdio.mjs', import.meta.url))] };
  const rig = await use(command);
  expect((await rig.call('echo', { text: 'hi' })).text).toBe('hi');
  await expect(connect({ ...command, env: { MODE: 'broken' } })).rejects.toThrow('DATABASE_URL is not set');
});

it('gives up on a tool that never answers', async () => {
  const server = new V1Server({ name: 'slow', version: '1' });
  server.registerTool('wait', { description: 'Waits', inputSchema: { n: z.number() } }, () => new Promise(() => {}));
  const rig = await use(server);
  await expect(rig.call('wait', { n: 1 }, { timeoutMs: 30 })).rejects.toThrow(/timed out/i);
});

it('names the tools it does have when one is missing', async () => {
  await expect((await use(goodServer(1))).tool('serch')).rejects.toThrow('There is no tool called "serch". Tools: search, delete_product');
});
