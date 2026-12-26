import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { TestClient } from './client.js';
import type { Issue } from './issues.js';

export interface ProbeOptions {
  /** Tools to call. Default: only tools marked `readOnlyHint`, because bad input may still run. */
  tools?: string[];
  /** Longest wait for one reply. Default: 5,000. */
  timeoutMs?: number;
}

export interface ProbeReport {
  issues: Issue[];
  /** Tools that were called. */
  probed: string[];
  /** Tools left alone because they are not marked read-only. */
  skipped: string[];
  calls: number;
}

type Args = Record<string, unknown>;
type Schema = Record<string, any>;

/** Sends invalid arguments and checks that the server refuses them cleanly, without hanging, crashing or leaking details. */
export async function probe(client: TestClient, options: ProbeOptions = {}): Promise<ProbeReport> {
  const tools = await client.tools();
  for (const name of options.tools ?? []) await client.tool(name);
  const chosen = tools.filter((t) => (options.tools ? options.tools.includes(t.name) : t.annotations?.readOnlyHint === true));
  const report: ProbeReport = {
    issues: [],
    probed: chosen.map((t) => t.name),
    skipped: tools.filter((t) => !chosen.includes(t)).map((t) => t.name),
    calls: 0,
  };
  const timeoutMs = options.timeoutMs ?? 5000;

  for (const tool of chosen) {
    const target = `tool ${tool.name}`;
    let leaked = false;
    for (const { what, args } of badInputs(tool)) {
      report.calls++;
      let text: string;
      let refused = true;
      try {
        const reply = await client.call(tool.name, args, { timeoutMs });
        refused = reply.isError;
        text = reply.text;
      } catch (error) {
        text = (error as Error).message;
        // -32602 is "invalid params", a proper way to refuse. -32001 is a timeout, -32000 a closed connection.
        const code = (error as { code?: number }).code;
        if (code === -32001) report.issues.push({ rule: 'hangs', level: 'error', target, message: `did not answer within ${timeoutMs} ms when given ${what}` });
        if (code === -32000 || /not connected|connection closed/i.test(text)) {
          report.issues.push({ rule: 'crashes', level: 'error', target, message: `the server stopped when given ${what}` });
          return report;
        }
      }
      if (!refused) report.issues.push({ rule: 'accepts-invalid-input', level: 'warning', target, message: `accepted ${what}` });
      if (!leaked && /\n\s+at .+:\d+:\d+|Traceback \(most recent call last\)/.test(text)) {
        leaked = true;
        report.issues.push({ rule: 'leaks-stack-trace', level: 'warning', target, message: `shows a stack trace to the model when given ${what}` });
      }
    }
  }
  return report;
}

/** Arguments that break the tool's own schema in one way each. */
export function badInputs(tool: Tool): Array<{ what: string; args: Args }> {
  const schema = tool.inputSchema as Schema;
  const properties = (schema.properties ?? {}) as Record<string, Schema>;
  const required = new Set<string>(schema.required ?? []);
  const good: Args = {};
  for (const name of required) good[name] = sample(resolve(properties[name], schema), schema);

  const cases: Array<{ what: string; args: Args }> = [];
  for (const name of required) {
    const { [name]: _removed, ...rest } = good;
    cases.push({ what: `no "${name}"`, args: rest });
  }
  for (const [name, raw] of Object.entries(properties)) {
    const property = resolve(raw, schema);
    const add = (what: string, value: unknown) => cases.push({ what: `${what} for "${name}"`, args: { ...good, [name]: value } });
    const wrong = wrongType(property);
    if (wrong !== undefined) add(`the wrong type (${JSON.stringify(wrong)})`, wrong);
    if (Array.isArray(property.enum)) add('a value that is not in the list', '__not_an_option__');
    if (typeof property.minimum === 'number') add('a number that is too small', property.minimum - 1);
    if (typeof property.maximum === 'number') add('a number that is too large', property.maximum + 1);
    if (typeof property.maxLength === 'number' && property.maxLength < 100_000) add('text that is too long', 'x'.repeat(property.maxLength + 1));
    if (property.minLength > 0) add('text that is too short', '');
  }
  return cases;
}

function resolve(schema: Schema | undefined, root: Schema, depth = 0): Schema {
  if (!schema || typeof schema !== 'object') return {};
  if (typeof schema.$ref !== 'string' || depth > 10) return schema;
  const found = schema.$ref
    .replace(/^#\/?/, '')
    .split('/')
    .reduce<any>((node, part) => node?.[part.replace(/~1/g, '/').replace(/~0/g, '~')], root);
  return resolve(found, root, depth + 1);
}

const typesOf = (schema: Schema): string[] => (Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []);

function wrongType(schema: Schema): unknown {
  const types = typesOf(schema);
  // Without a plain type, such as in anyOf, it is not certain what counts as wrong.
  if (types.length === 0) return undefined;
  if (!types.includes('object')) return { unexpected: true };
  if (!types.includes('string')) return 'unexpected';
  return undefined;
}

function sample(schema: Schema, root: Schema, depth = 0): unknown {
  if (schema.const !== undefined) return schema.const;
  if (Array.isArray(schema.enum)) return schema.enum[0];
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0];
  const option = schema.anyOf?.[0] ?? schema.oneOf?.[0];
  if (option && depth < 5) return sample(resolve(option, root), root, depth + 1);
  switch (typesOf(schema)[0]) {
    case 'number':
    case 'integer':
      return schema.minimum ?? (typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum + 1 : Math.min(1, schema.maximum ?? 1));
    case 'boolean':
      return true;
    case 'array':
      return Array.from({ length: schema.minItems ?? 0 }, () => sample(resolve(schema.items, root), root, depth + 1));
    case 'object': {
      if (depth > 5) return {};
      return Object.fromEntries((schema.required ?? []).map((name: string) => [name, sample(resolve(schema.properties?.[name], root), root, depth + 1)]));
    }
    case 'null':
      return null;
    default:
      if (schema.format === 'email') return 'test@example.com';
      if (schema.format === 'uri' || schema.format === 'url') return 'https://example.com';
      if (schema.format === 'date') return '2026-01-01';
      if (schema.format === 'date-time') return '2026-01-01T00:00:00Z';
      if (schema.format === 'uuid') return '123e4567-e89b-42d3-a456-426614174000';
      return 'test'.padEnd(schema.minLength ?? 0, 'x').slice(0, schema.maxLength ?? undefined);
  }
}
