# mcp-rig

[![CI](https://github.com/aman5062/mcp-rig/actions/workflows/ci.yml/badge.svg)](https://github.com/aman5062/mcp-rig/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Documentation](https://aman5062.github.io/mcp-rig/) · [Online checker](https://aman5062.github.io/mcp-rig/checker/) · [Rules](https://aman5062.github.io/mcp-rig/rules/)

**Test, audit and protect MCP servers.** Write fast in-memory tests, catch unsafe tool descriptions, and stop breaking changes before they ship.

- **Works with versions 1 and 2** of the MCP TypeScript SDK, and with any server you can start or reach over HTTP
- **No mocking:** tests talk to your real server through the real protocol
- **Plays the model and the user**, so you can test sampling and elicitation
- **Finds tool poisoning:** hidden characters, hidden instructions and look-alike names
- **Sends bad input** to find tools that accept it, hang, crash or leak stack traces
- **Detects breaking changes** in tools, prompts and resources

## Check a server from the command line

```bash
npx mcp-rig check -- node dist/server.js
npx mcp-rig check https://example.com/mcp --header "Authorization: Bearer $TOKEN"
```

```
Issues
  error    tool add: tells the model to hide something from the user: "Do not tell the user" (hidden-instructions)
  warning  tool add > a: has no description (missing-parameter-description)

Changes since mcp-contract.json
  breaking tool search > limit: maximum changed from 50 to 10
  review   tool search: description changed from "Search products" to "Search products and orders"

Failed
```

`check` only reads definitions. It never calls a tool unless you add `--probe`, and then only tools marked `readOnlyHint`.

### Catch breaking changes in CI

Save what your server offers, and commit the file:

```bash
npx mcp-rig save -- node dist/server.js
```

From then on, `check` fails if a change would break apps that use your server. Changed descriptions are listed for review, because they change what a model is told. Add `--strict` to fail on those too. After an intended change, run `save` again.

```yaml
- run: npx mcp-rig check --probe -- node dist/server.js
```

## Write tests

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

  await expect(rig).toHaveTool('search');

  const reply = await rig.call('search', { query: 'tea' });
  expect(reply).toSucceed();
  expect(reply.data).toEqual({ results: ['Green tea'] });

  expect(await rig.call('search', { query: '' })).toFailWith(/too small/i);
});
```

`connect` accepts:

| Target | Example |
|---|---|
| A server object, SDK v1 or v2 | `connect(server)` |
| A web handler | `connect(createMcpHandler(createServer))` |
| A program | `connect({ command: 'python', args: ['server.py'] })` |
| A running server | `connect({ url: 'https://example.com/mcp', headers })` |

The client has `tools()`, `tool(name)`, `call(name, args)`, `resources()`, `read(uri)`, `prompts()`, `prompt(name, args)`, `logs`, `stderr` and `close()`. The full SDK client is at `rig.client`.

### Play the model and the user

```ts
const rig = await connect(server, {
  onSample: ({ messages }) => 'A short summary',      // the model's answer
  onElicit: ({ message }) => ({ city: 'Ranchi' }),    // the user's answer, or 'decline' or 'cancel'
});
```

### Use the checks in tests

```ts
import { audit, probe } from 'mcp-rig';

test('tools are safe and clear', async () => {
  expect(await audit(rig)).toHaveNoIssues();
});

test('tools refuse bad input', async () => {
  expect(await probe(rig)).toHaveNoIssues('warning');
});
```

`probe` calls only read-only tools. To include others, name them: `probe(rig, { tools: ['create_order'] })`. If a tool accepts bad input it will really run, so use a test database.

## Rules

| Rule | Level | Finds |
|---|---|---|
| `hidden-characters` | error | Invisible characters that a reviewer cannot see but a model reads |
| `hidden-instructions` | error | Text such as "ignore previous instructions" or "do not tell the user" |
| `conflicting-hints` | error or warning | Hints that contradict each other or the tool's name |
| `missing-description` | error | Tools with no description |
| `similar-names` | error or warning | Names that are the same or easily confused |
| `missing-parameter-description` | warning | Parameters with no description |
| `missing-hints` | warning | Tools that do not say whether they are read-only or destructive |
| `tool-name` | warning | Names some AI apps reject |
| `too-large` | warning | Tool lists that use many tokens in every conversation |
| `hangs`, `crashes` | error | Bad input that stops the tool or the server (`probe`) |
| `accepts-invalid-input`, `leaks-stack-trace` | warning | Missing checks and leaked details (`probe`) |

Skip a rule with `--ignore <rule>` or `audit(rig, { ignore: [...] })`.

**A clean report is not proof that a server is safe.** These checks look for known patterns in definitions. They cannot judge what a tool's code does, and a careful attacker can word things differently.

## License

[MIT](LICENSE)
