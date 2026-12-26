---
title: Testing MCP servers: common questions | mcp-rig
description: Answers about testing MCP servers written in any language, SDK v1 and v2, private servers, CI, safety of the checks, and MCP Inspector.
h1: Common questions
lead: Short answers about testing and checking MCP servers.
nav: Questions
group: Reference
order: 8
---
## Does it work with servers written in Python, Go or other languages?

Yes. The command line tool works with any server you can start with a command or reach over HTTP. Tests can also start one with `connect({ command, args })`. Only in-memory tests need the TypeScript SDK.

## Does it work with version 2 of the MCP TypeScript SDK?

Yes. It is tested with servers from versions 1 and 2, and with web handlers from version 2.

## Is it safe to run on a real server?

`check` only reads definitions, so it does not call any tool. With `--probe`, it calls tools marked `readOnlyHint` with invalid arguments. If a tool is marked wrongly and accepts bad input, it will run, so use a test server for that.

## Is it safe to check a server I do not trust?

Starting a server runs its code on your computer. Use a container or virtual machine, or paste its tool list into the [online checker](checker/), which runs nothing.

## Does a passing check mean the server is secure?

No. It means no known pattern was found in the definitions. It cannot judge the code behind a tool. See [what a scanner cannot do](mcp-tool-poisoning/#what-a-scanner-cannot-do).

## Does it send my data anywhere?

No. It connects only to the server you name, and the online checker runs in your browser.

## My server needs an API key. How do I pass it?

A started server does not get your environment variables automatically. Name the ones it needs:

```bash
npx mcp-rig check --env GITHUB_TOKEN -- node dist/server.js
```

Only the name is on the command line, so the value stays out of your shell history.

## How is it different from MCP Inspector?

MCP Inspector is made for exploring a server by hand. mcp-rig is made for automatic checks: tests, safety rules and comparing versions.

## Does it use an AI model?

No. The checks are ordinary code, so they are free to run and give the same result every time.

## Can I use it in a commercial project?

Yes. It is free under the MIT license.
