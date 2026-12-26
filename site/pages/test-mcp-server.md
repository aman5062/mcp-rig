---
title: How to test an MCP server with Vitest or Jest | mcp-rig
description: Write automated tests for MCP tools, resources and prompts in TypeScript. In-memory, with real protocol messages, sampling, elicitation and bad input.
h1: How to test an MCP server
lead: Call your real server from a test, in memory, through the same protocol an AI app uses.
nav: Test a server
group: Start here
order: 2
---
Calling a tool's function directly misses many problems: a wrong schema, a tool that was never registered, or an error in the wrong form. mcp-rig connects a real client to your real server, so the test sees what an AI app would see.

```bash
npm install -D mcp-rig vitest
```

## Make the server easy to test

Create the server in a function, and start it somewhere else. Then each test can have its own:

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export function createServer() {
  const server = new McpServer({ name: 'tea-shop', version: '1.0.0' });
  server.registerTool(
    'search',
    { description: 'Find teas by name', inputSchema: { query: z.string().min(1).describe('Part of the name') }, annotations: { readOnlyHint: true } },
    async ({ query }) => ({ content: [{ type: 'text', text: JSON.stringify(findTeas(query)) }] }),
  );
  return server;
}
```

## Test a tool

```ts
import { connect } from 'mcp-rig';
import 'mcp-rig/matchers';
import { expect, test } from 'vitest';
import { createServer } from '../src/server.js';

test('search', async () => {
  await using rig = await connect(createServer());

  await expect(rig).toHaveTool('search');
  expect((await rig.call('search', { query: 'chai' })).data).toEqual(['Masala chai']);
  expect(await rig.call('search', { query: '' })).toFailWith(/too small/i);
});
```

`await using` closes the connection when the test ends. If your setup does not support it, call `await rig.close()`.

A reply has `text`, `data` (structured content, or the text read as JSON), `isError` and `raw`.

## Test resources and prompts

```ts
expect(await rig.read('shop://about')).toContain('tea');

const prompt = await rig.prompt('review', { product: 'chai' });
expect(prompt.messages).toHaveLength(1);
```

## Test sampling and elicitation

Some servers ask the model for text (sampling) or ask the user a question (elicitation). Play both parts:

```ts
const rig = await connect(createServer(), {
  onSample: ({ messages }) => 'A short summary',
  onElicit: ({ message }) => ({ city: 'Ranchi' }), // or 'decline' or 'cancel'
});
```

## Test bad input

`probe` sends arguments that break each tool's own schema, and reports tools that accept them, hang, crash or show a stack trace:

```ts
import { audit, probe } from 'mcp-rig';

test('tools are clear and strict', async () => {
  await using rig = await connect(createServer());
  expect(await audit(rig)).toHaveNoIssues();
  expect(await probe(rig)).toHaveNoIssues('warning');
});
```

It calls only tools marked `readOnlyHint`. To include others, name them with `probe(rig, { tools: ['create_order'] })`. If a tool accepts bad input, it really runs, so use a test database.

## Test a server in another language

Start it as a program, or connect to its address:

```ts
await connect({ command: 'python', args: ['server.py'], env: { API_KEY: 'test' } });
await connect({ url: 'http://localhost:3000/mcp', headers: { Authorization: 'Bearer test' } });
```

A started program gets only basic environment variables and those you list in `env`. If it fails to start, the error includes what it printed.

## Use it with Jest

The matchers import Vitest, so in Jest add them yourself:

```ts
import { matchers } from 'mcp-rig';

expect.extend(matchers as any);
```

mcp-rig works with both `import` and `require`.
