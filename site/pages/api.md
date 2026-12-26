---
title: Command line and API reference | mcp-rig
description: Every mcp-rig command, option and exit code, plus connect, audit, probe, contracts and matchers for testing MCP servers in TypeScript.
h1: Command line and API reference
lead: Every command, function and matcher.
nav: API reference
group: Reference
order: 7
---
## Command line

```bash
npx mcp-rig check [options] -- <command> [args]
npx mcp-rig check [options] <url>
npx mcp-rig save  [options] -- <command> [args]
```

| Option | Meaning |
|---|---|
| `--probe` | Also send bad input to tools marked read-only |
| `--contract <file>` | Contract file. Default: `mcp-contract.json` |
| `--strict` | Fail on warnings, and on changes that need review |
| `--ignore <rule>` | Skip a rule. Can be repeated |
| `--env <NAME>` | Pass one of your environment variables to the command. Can be repeated |
| `--header <h>` | A header for a URL, as `"Name: value"`. Can be repeated |
| `--timeout <ms>` | Longest wait for a reply. Default: 10000 |
| `--json` | Print the result as JSON |

Exit codes: `0` passed, `1` problems found, `2` could not run.

## connect

`connect(target, options?)` returns a [test client](api/#testclient).

| Target | Example |
|---|---|
| A server object, SDK version 1 or 2 | `connect(server)` |
| A web handler | `connect(createMcpHandler(createServer))` |
| A program | `connect({ command, args, env, cwd })` |
| A running server | `connect({ url, headers })` |

| Option | Meaning |
|---|---|
| `onSample` | Plays the model. Return text or a full result |
| `onElicit` | Plays the user. Return the answers, `'decline'` or `'cancel'` |
| `timeoutMs` | Longest wait for any reply. Default: 10,000 |

## TestClient

| Member | What it does |
|---|---|
| `tools()`, `tool(name)` | All tools, or one |
| `call(name, args?, { timeoutMs }?)` | Calls a tool and returns a `ToolReply` |
| `resources()`, `resourceTemplates()` | What can be read |
| `read(uri)` | A resource's text, or base64 for binary data |
| `prompts()`, `prompt(name, args?)` | All prompts, or one filled in |
| `instructions` | The server's instructions to the model |
| `logs` | Log messages the server has sent |
| `stderr` | What a started program has written to its error output |
| `client` | The full SDK client, for anything else |
| `close()` | Ends the connection |

A `ToolReply` has `text`, `data`, `content`, `isError` and `raw`.

## Matchers

Add them with `import 'mcp-rig/matchers'`. This needs Vitest 5 or later.

| Matcher | Passes when |
|---|---|
| `expect(reply).toSucceed()` | The tool worked |
| `expect(reply).toFailWith(message?)` | The tool failed, with this text or pattern in its message |
| `await expect(rig).toHaveTool(name)` | The server has this tool |
| `expect(result).toHaveNoIssues(level?)` | `audit` or `probe` found no errors. With `'warning'`, no warnings either |

## audit

`audit(rig, { ignore, maxToolTokens }?)` checks definitions and returns a list of issues. It never calls a tool. Each issue has `rule`, `level`, `target` and `message`.

## probe

`probe(rig, { tools, timeoutMs }?)` sends bad input. It returns `issues`, `probed`, `skipped` and `calls`. By default it calls only tools marked `readOnlyHint`.

## Contracts

```ts
import { captureContract, compareContracts } from 'mcp-rig';

const before = await captureContract(oldServer);
const after = await captureContract(newServer);
const changes = compareContracts(before, after); // [{ level, target, message }]
```

`level` is `breaking`, `review` or `safe`.
