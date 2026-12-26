---
title: MCP server checks: all rules and how to fix them | mcp-rig
description: Every rule mcp-rig checks in an MCP server, from hidden instructions to missing descriptions, what each one means and how to fix or skip it.
h1: Rules
lead: What each check looks for, and how to fix it.
nav: Rules
group: Reference
order: 6
---
Errors fail the build. Warnings fail it only with `--strict`.

## Safety

| Rule | Level | What it finds | How to fix it |
|---|---|---|---|
| `hidden-instructions` | error | Text such as "ignore previous instructions" or "do not tell the user", or names of files that hold secrets | Describe only what the tool does |
| `hidden-characters` | error | Invisible characters in names or descriptions | Remove them. They often come from copied text |
| `similar-names` | error or warning | Two tools with the same name, or names that differ only by case or punctuation | Rename one |
| `conflicting-hints` | error or warning | A tool that is both read-only and destructive, or a read-only tool called something like `delete_note` | Correct the hints or the name |

## Clarity

| Rule | Level | What it finds | How to fix it |
|---|---|---|---|
| `missing-description` | error | A tool with no description | Say what it does and when to use it |
| `missing-parameter-description` | warning | A parameter with no description | Add one, for example with `.describe()` in Zod |
| `missing-hints` | warning | A tool that does not say whether it changes anything | Set `readOnlyHint` or `destructiveHint` |
| `tool-name` | warning | A name some AI apps refuse | Use up to 64 letters, digits, `_` and `-` |
| `too-large` | warning | Definitions that use about 10,000 tokens or more in every conversation | Shorten descriptions or split the server |

## Bad input

These run only with `--probe` or `probe()`.

| Rule | Level | What it finds | How to fix it |
|---|---|---|---|
| `hangs` | error | No answer within the time limit | Check input first, and set a timeout on outside calls |
| `crashes` | error | The server stopped | Catch errors in the tool and return them |
| `accepts-invalid-input` | warning | A tool that accepted arguments its own schema forbids | Check arguments against the schema |
| `leaks-stack-trace` | warning | An error that shows your code's file names and lines | Return a short message and log the details |

## Skip a rule

```bash
npx mcp-rig check --ignore missing-hints -- node dist/server.js
```

```ts
await audit(rig, { ignore: ['missing-hints'] });
```

If a rule is wrong about your server, please [open an issue](https://github.com/aman5062/mcp-rig/issues) with the text that caused it.
