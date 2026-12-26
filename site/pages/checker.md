---
title: MCP tool checker: scan tool definitions online | mcp-rig
description: Paste your MCP tools/list result to find tool poisoning, hidden characters and unclear definitions, or compare two versions for breaking changes.
h1: Check MCP tools in your browser
lead: Paste tool definitions to find unsafe or unclear ones, or compare two versions.
nav: Online checker
group: Start here
order: 3
---
Nothing is uploaded. The checks run on this page.

## Find problems

Paste the result of `tools/list`. The example has a poisoned tool in it.

<div class="demo" data-demo="audit"><label>Tool definitions, as JSON<textarea spellcheck="false" style="min-height:300px"></textarea></label><p><button type="button" class="main">Check</button></p><p class="status" role="status"></p><ul class="findings"></ul></div>

A clean result means that no known pattern was found. It is **not proof** that a server is safe, because these checks cannot see what a tool's code does.

## Compare two versions

<div class="demo" data-demo="compare"><div class="pair"><label>Before<textarea spellcheck="false" style="min-height:260px"></textarea></label><label>After<textarea spellcheck="false" style="min-height:260px"></textarea></label></div><p><button type="button" class="main">Compare</button></p><p class="status" role="status"></p><ul class="findings"></ul></div>

- **breaking** stops working for apps that use the server today.
- **review** still works, but changes what a model is told.
- **safe** only adds something.

To do this on every change, see [catch breaking changes in CI](mcp-breaking-changes-ci/).
