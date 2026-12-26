---
title: Catch breaking changes in an MCP server with CI | mcp-rig
description: Save your MCP server's tools, prompts and resources as a contract, then fail GitHub Actions when a change would break the apps and agents that use it.
h1: Catch breaking changes in CI
lead: Save what your server offers today, and be told when a change would break the apps that use it.
nav: Breaking changes in CI
group: Guides
order: 4
---
A small edit to a tool can break every app that uses it: a renamed field, a new required argument, or a stricter limit. The code still compiles and your own tests still pass.

## Save a contract

```bash
npx mcp-rig save -- node dist/server.js
```

This writes `mcp-contract.json`, a readable list of your tools, prompts and resources. Commit it.

## Check it on every change

```bash
npx mcp-rig check -- node dist/server.js
```

The command exits with 1 if something is wrong, which fails the build. In GitHub Actions:

```yaml
name: MCP
on: [push, pull_request]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - run: npm run build
      - run: npx mcp-rig check --probe -- node dist/server.js
```

Install mcp-rig as a development dependency, so every run uses the same version.

## What counts as breaking

| Change | Level |
|---|---|
| A tool, prompt, resource or field was removed | breaking |
| A new required argument, or one that became required | breaking |
| A type changed, or an allowed value was removed | breaking |
| A stricter limit, such as a lower maximum | breaking |
| An output field became optional or was removed | breaking |
| A description, instruction or hint changed | review |
| A new tool or optional argument | safe |
| A looser limit | safe |

Output is judged the other way round from input. Accepting more input is safe, but returning a value that apps have never seen can break them.

## Why description changes are listed

A model decides what to do by reading your descriptions, so a new sentence can change its behaviour. It is also how a server that people already trust can turn harmful. Add `--strict` to fail on these too.

## When the change is intended

Run `save` again and commit the new file. The difference then shows up in the pull request, where someone can review it.

## Watch a server you depend on

This also works for servers that other people run. Save a contract today, and check it on a schedule:

```bash
npx mcp-rig check https://example.com/mcp --header "Authorization: Bearer $TOKEN" --strict
```
