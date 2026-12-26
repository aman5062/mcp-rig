import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'tsup';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = fileURLToPath(new URL('./fixtures/stdio.mjs', import.meta.url));
let dir: string;
let cli: string;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mcp-rig-'));
  const outDir = join(root, 'node_modules', '.cache', 'mcp-rig-cli');
  await build({ entry: [join(root, 'src/cli.ts')], format: ['esm'], outDir, silent: true, config: false });
  cli = join(outDir, 'cli.js');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (mode: string, args: string[], command = [process.execPath, server]) =>
  new Promise<{ code: number; out: string; err: string }>((resolve) =>
    execFile(process.execPath, [cli, ...args, ...(command.length ? ['--env', 'MODE', '--', ...command] : [])], { cwd: dir, env: { ...process.env, MODE: mode } }, (error, out, err) =>
      resolve({ code: error ? Number(error.code) : 0, out, err }),
    ),
  );

describe('command line', () => {
  it('passes, saves a contract, then fails on a breaking change', async () => {
    expect(await run('good', ['check'])).toMatchObject({ code: 0, out: expect.stringContaining('no saved contract yet') });
    expect(await run('good', ['save'])).toMatchObject({ code: 0, out: expect.stringContaining('Saved 1 tools') });
    expect(JSON.parse(readFileSync(join(dir, 'mcp-contract.json'), 'utf8')).tools).toHaveProperty('echo');
    expect(await run('good', ['check', '--strict', '--probe'])).toMatchObject({ code: 0, out: expect.stringContaining('Bad input: 2 calls to 1 tools') });
    const changed = await run('changed', ['check']);
    expect(changed.code).toBe(1);
    expect(changed.out).toMatch(/breaking tool echo > times: was added and is required/);
  });

  it('fails on a poisoned tool and prints JSON', async () => {
    const { code, out } = await run('poisoned', ['check', '--json', '--contract', 'none.json']);
    expect(code).toBe(1);
    expect(JSON.parse(out)).toMatchObject({ passed: false, changes: null, issues: [{ rule: 'hidden-instructions', level: 'error', target: 'tool echo' }] });
  });

  it('explains problems with exit code 2', async () => {
    expect(await run('broken', ['check'])).toMatchObject({ code: 2, err: expect.stringContaining('DATABASE_URL is not set') });
    expect(await run('good', ['check'], [])).toMatchObject({ code: 2, err: expect.stringContaining('Give either a URL') });
    expect(await run('good', ['check', '--nope'], [])).toMatchObject({ code: 2, err: expect.stringContaining('--help') });
    expect(await run('good', ['--help'], [])).toMatchObject({ code: 0, out: expect.stringContaining('Usage') });
  });
});
