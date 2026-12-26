---
title: mcp-rig: test, audit and protect MCP servers in TypeScript
description: Write fast in-memory tests for MCP servers, find tool poisoning and unsafe definitions, and catch breaking changes in CI. Works with SDK v1 and v2.
h1: Know your MCP server works, and stays safe
lead: Test tools in memory, catch unsafe descriptions, and stop breaking changes before they ship.
nav: Overview
group: Start here
order: 1
---
Check any MCP server now, without installing anything first:

```bash
npx mcp-rig check -- node dist/server.js
```

```text
Issues
  error    tool add: tells the model to hide something from the user: "Do not tell the user" (hidden-instructions)
  warning  tool add > a: has no description (missing-parameter-description)

Changes since mcp-contract.json
  breaking tool search > limit: maximum changed from 50 to 10

Failed
```

This starts the server and reads its definitions. It never calls a tool unless you ask it to. You can also [check tool definitions in your browser](checker/).

## What it does

- **[Tests](test-mcp-server/):** talk to your real server through the real protocol, in memory, with Vitest or Jest.
- **[Safety checks](mcp-tool-poisoning/):** find hidden instructions, invisible characters and names that are easily confused.
- **[Contracts](mcp-breaking-changes-ci/):** save what your server offers and fail the build when a change would break apps that use it.
- **Bad input:** find tools that accept invalid arguments, hang, crash or leak stack traces.

It works with versions 1 and 2 of the MCP TypeScript SDK, and with a server in any language that you can start or reach over HTTP.

## A first test

```bash
npm install -D mcp-rig vitest
```

```ts
import { connect } from 'mcp-rig';
import 'mcp-rig/matchers';
import { expect, test } from 'vitest';
import { createServer } from '../src/server.js';

test('search finds products', async () => {
  await using rig = await connect(createServer());
  const reply = await rig.call('search', { query: 'tea' });
  expect(reply).toSucceed();
  expect(reply.data).toEqual({ results: ['Green tea'] });
});
```

## How it differs from MCP Inspector

[MCP Inspector](https://www.npmjs.com/package/@modelcontextprotocol/inspector) is the official tool for exploring a server by hand while you build it. mcp-rig is for checks that run by themselves on every change. Many projects will want both.
