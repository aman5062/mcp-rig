#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { audit } from './audit.js';
import { connect, type Target, type TestClient } from './client.js';
import { captureContract, compareContracts, type Change, type Contract } from './contract.js';
import type { Issue } from './issues.js';
import { probe, type ProbeReport } from './probe.js';

const HELP = `mcp-rig: test, audit and protect MCP servers

Usage
  mcp-rig check [options] -- <command> [args]   Check a server started by a command
  mcp-rig check [options] <url>                 Check a running server
  mcp-rig save  [options] -- <command> [args]   Save what the server offers, to compare with later

check looks for unsafe or unclear tool definitions. If a saved contract exists, it also
reports what has changed since. It never calls a tool unless you add --probe.

Options
  --probe             Also send bad input to tools marked read-only
  --contract <file>   Contract file (default: mcp-contract.json)
  --strict            Fail on warnings and on changes that need review
  --ignore <rule>     Skip a rule. Can be repeated
  --env <NAME>        Pass an environment variable to the command. Can be repeated
  --header <h>        Header for a URL, as "Name: value". Can be repeated
  --timeout <ms>      Longest wait for a reply (default: 10000)
  --json              Print the result as JSON
  -h, --help          Show this help

Exit codes: 0 passed, 1 problems found, 2 could not run`;

class UsageError extends Error {}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const dashes = argv.indexOf('--');
  const command = dashes === -1 ? [] : argv.slice(dashes + 1);
  const { values, positionals } = parseArgs({
    args: dashes === -1 ? argv : argv.slice(0, dashes),
    allowPositionals: true,
    options: {
      probe: { type: 'boolean', default: false },
      contract: { type: 'string', default: 'mcp-contract.json' },
      strict: { type: 'boolean', default: false },
      ignore: { type: 'string', multiple: true, default: [] },
      env: { type: 'string', multiple: true, default: [] },
      header: { type: 'string', multiple: true, default: [] },
      timeout: { type: 'string', default: '10000' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [action, url, ...extra] = positionals;
  if (values.help || !action) {
    console.log(HELP);
    return values.help ? 0 : 2;
  }
  if (action !== 'check' && action !== 'save') throw new UsageError(`Unknown command "${action}"`);
  if (extra.length > 0 || Boolean(url) === command.length > 0) throw new UsageError('Give either a URL, or a command after --');
  const timeoutMs = Number(values.timeout);
  if (!(timeoutMs > 0)) throw new UsageError('--timeout must be a number of milliseconds');

  const client = await connect(target(url, command, values.env, values.header), { timeoutMs });
  try {
    if (action === 'save') {
      const contract = await captureContract(client);
      writeFileSync(values.contract, `${JSON.stringify(contract, null, 2)}\n`);
      console.log(`Saved ${Object.keys(contract.tools).length} tools, ${Object.keys(contract.prompts).length} prompts and ${contract.resources.length} resources to ${values.contract}`);
      return 0;
    }
    return await check(client, values);
  } finally {
    await client.close();
  }
}

function target(url: string | undefined, command: string[], envNames: string[], headerLines: string[]): Target {
  if (url) {
    if (!/^https?:\/\//.test(url) || !URL.canParse(url)) throw new UsageError(`"${url}" is not a web address`);
    const headers = Object.fromEntries(
      headerLines.map((line) => {
        const colon = line.indexOf(':');
        if (colon < 1) throw new UsageError('Write headers as "Name: value"');
        return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
      }),
    );
    return { url, headers };
  }
  const env: Record<string, string> = {};
  for (const name of envNames) {
    const value = process.env[name];
    if (value === undefined) throw new UsageError(`The environment variable ${name} is not set`);
    env[name] = value;
  }
  return { command: command[0]!, args: command.slice(1), env };
}

async function check(client: TestClient, options: { probe: boolean; contract: string; strict: boolean; ignore: string[]; json: boolean }): Promise<number> {
  const issues = await audit(client, { ignore: options.ignore });
  let changes: Change[] | undefined;
  if (existsSync(options.contract)) {
    let saved: Contract;
    try {
      saved = JSON.parse(readFileSync(options.contract, 'utf8'));
      if (saved.version !== 1 || !saved.tools || !saved.prompts || !saved.resources) throw new Error();
    } catch {
      throw new UsageError(`${options.contract} is not a contract made by mcp-rig`);
    }
    changes = compareContracts(saved, await captureContract(client));
  }
  let probed: ProbeReport | undefined;
  if (options.probe) {
    probed = await probe(client, { timeoutMs: Math.min(5000, client.timeoutMs) });
    issues.push(...probed.issues.filter((i) => !options.ignore.includes(i.rule)));
  }

  const failed =
    issues.some((i) => options.strict || i.level === 'error') || (changes ?? []).some((c) => c.level === 'breaking' || (options.strict && c.level === 'review'));

  if (options.json) {
    console.log(JSON.stringify({ passed: !failed, issues, changes: changes ?? null, probe: probed ? { probed: probed.probed, skipped: probed.skipped, calls: probed.calls } : null }, null, 2));
  } else print(issues, changes, probed, options.contract, failed);
  return failed ? 1 : 0;
}

/** Shows control and invisible characters as codes, so a server cannot change what the terminal displays. */
const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);

function print(issues: Issue[], changes: Change[] | undefined, probed: ProbeReport | undefined, contract: string, failed: boolean): void {
  const colour = process.stdout.isTTY && !process.env.NO_COLOR;
  const paint = (code: number, text: string) => (colour ? `\x1b[${code}m${text}\x1b[0m` : text);
  const shade: Record<string, number> = { error: 31, breaking: 31, warning: 33, review: 33, safe: 32 };
  const line = (level: string, target: string, message: string, rule = '') =>
    console.log(`  ${paint(shade[level]!, level.padEnd(8))} ${clean(target)}: ${clean(message)}${rule ? paint(2, ` (${rule})`) : ''}`);

  console.log('Issues');
  for (const i of [...issues].sort((a, b) => Number(a.level === 'warning') - Number(b.level === 'warning'))) line(i.level, i.target, i.message, i.rule);
  if (issues.length === 0) console.log('  none');

  console.log(`\nChanges since ${contract}`);
  if (!changes) console.log('  no saved contract yet; run "mcp-rig save" to start tracking changes');
  else if (changes.length === 0) console.log('  none');
  else for (const c of changes) line(c.level, c.target, c.message);

  if (probed) {
    console.log(`\nBad input: ${probed.calls} calls to ${probed.probed.length} tools`);
    if (probed.skipped.length) console.log(`  not called, because they are not marked read-only: ${clean(probed.skipped.join(', '))}`);
  }
  console.log(`\n${failed ? paint(31, 'Failed') : paint(32, 'Passed')}`);
}

main().then(
  (code) => (process.exitCode = code),
  (error) => {
    const usage = error instanceof UsageError || error?.code?.startsWith?.('ERR_PARSE_ARGS');
    console.error(clean(String(error.message)).replaceAll('\\u{a}', '\n') + (usage ? '\n\nRun "mcp-rig --help" for help.' : ''));
    process.exitCode = 2;
  },
);
