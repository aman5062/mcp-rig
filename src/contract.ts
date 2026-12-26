import type { TestClient } from './client.js';

type Json = Record<string, any>;

/** What a server promises to the apps that use it. Safe to commit. */
export interface Contract {
  version: 1;
  instructions?: string;
  tools: Record<string, { description?: string; inputSchema: Json; outputSchema?: Json; annotations?: Json }>;
  prompts: Record<string, { description?: string; arguments: Record<string, { required: boolean }> }>;
  /** Fixed resource addresses and templates. */
  resources: string[];
}

/**
 * `breaking` stops working for apps that use the server today. `review` still works, but changes what a model
 * is told, which is also how a trusted server can turn harmful. `safe` only adds something.
 */
export type ChangeLevel = 'breaking' | 'review' | 'safe';

export interface Change {
  level: ChangeLevel;
  target: string;
  message: string;
}

export async function captureContract(client: TestClient): Promise<Contract> {
  const [tools, prompts, resources, templates] = await Promise.all([
    client.tools(),
    client.prompts(),
    client.resources(),
    client.resourceTemplates().catch(() => []),
  ]);
  const byName = <T extends { name: string }, R>(items: T[], pick: (item: T) => R) =>
    Object.fromEntries([...items].sort((a, b) => (a.name < b.name ? -1 : 1)).map((item) => [item.name, pick(item)]));

  return {
    version: 1,
    ...(client.instructions ? { instructions: client.instructions } : {}),
    tools: byName(tools, (t) => ({
      ...(t.description ? { description: t.description } : {}),
      inputSchema: sortKeys(t.inputSchema),
      ...(t.outputSchema ? { outputSchema: sortKeys(t.outputSchema) } : {}),
      ...(t.annotations ? { annotations: sortKeys(t.annotations) } : {}),
    })),
    prompts: byName(prompts, (p) => ({
      ...(p.description ? { description: p.description } : {}),
      arguments: Object.fromEntries((p.arguments ?? []).map((a) => [a.name, { required: a.required === true }])),
    })),
    resources: [...resources.map((r) => r.uri), ...templates.map((t) => t.uriTemplate)].sort(),
  };
}

export function compareContracts(before: Contract, after: Contract): Change[] {
  const changes: Change[] = [];
  const add = (level: ChangeLevel, target: string, message: string) => changes.push({ level, target, message });
  const text = (target: string, what: string, a: string | undefined, b: string | undefined) => {
    if (a !== b) add('review', target, `${what} changed from ${quote(a)} to ${quote(b)}`);
  };

  text('server', 'instructions', before.instructions, after.instructions);

  for (const [name, old] of Object.entries(before.tools)) {
    const target = `tool ${name}`;
    const now = own(after.tools, name);
    if (!now) {
      add('breaking', target, 'was removed');
      continue;
    }
    text(target, 'description', old.description, now.description);
    if (!same(old.annotations, now.annotations)) add('review', target, `hints changed from ${JSON.stringify(old.annotations ?? {})} to ${JSON.stringify(now.annotations ?? {})}`);
    compareSchema(old.inputSchema, now.inputSchema, 'input', target, add);
    if (old.outputSchema && !now.outputSchema) add('breaking', target, 'no longer describes its output');
    else if (old.outputSchema && now.outputSchema) compareSchema(old.outputSchema, now.outputSchema, 'output', target, add);
    else if (now.outputSchema) add('safe', target, 'now describes its output');
  }
  for (const name of Object.keys(after.tools)) if (!own(before.tools, name)) add('safe', `tool ${name}`, 'was added');

  for (const [name, old] of Object.entries(before.prompts)) {
    const target = `prompt ${name}`;
    const now = own(after.prompts, name);
    if (!now) {
      add('breaking', target, 'was removed');
      continue;
    }
    text(target, 'description', old.description, now.description);
    for (const [arg, { required }] of Object.entries(now.arguments)) {
      const previous = own(old.arguments, arg);
      if (required && !previous?.required) add('breaking', `${target} > ${arg}`, 'is now required');
      else if (!previous) add('safe', `${target} > ${arg}`, 'was added');
    }
    for (const arg of Object.keys(old.arguments)) if (!own(now.arguments, arg)) add('breaking', `${target} > ${arg}`, 'was removed');
  }
  for (const name of Object.keys(after.prompts)) if (!own(before.prompts, name)) add('safe', `prompt ${name}`, 'was added');

  for (const uri of before.resources) if (!after.resources.includes(uri)) add('breaking', `resource ${uri}`, 'was removed');
  for (const uri of after.resources) if (!before.resources.includes(uri)) add('safe', `resource ${uri}`, 'was added');

  const order: ChangeLevel[] = ['breaking', 'review', 'safe'];
  return changes.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}

/** Keys the comparison below understands. A change in any other key is reported for review. */
const COMPARED = new Set(['type', 'properties', 'required', 'enum', 'items', 'description', 'title', 'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'additionalProperties', '$schema']);

/**
 * For input, accepting less than before is breaking. For output it is the other way round:
 * returning something apps have not seen before, or leaving something out, is breaking.
 */
function compareSchema(old: Json, now: Json, side: 'input' | 'output', target: string, add: (level: ChangeLevel, target: string, message: string) => void): void {
  if (same(old, now)) return;
  const narrower: ChangeLevel = side === 'input' ? 'breaking' : 'safe';
  const wider: ChangeLevel = side === 'input' ? 'safe' : 'breaking';
  const label = side === 'output' ? ' in the output' : '';

  if (old.description !== now.description) add('review', target, `description${label} changed from ${quote(old.description)} to ${quote(now.description)}`);

  const [oldTypes, newTypes] = [types(old), types(now)];
  if (oldTypes && newTypes) {
    if (oldTypes.some((t) => !accepts(newTypes, t))) add(narrower, target, `type${label} changed from ${oldTypes.join(' or ')} to ${newTypes.join(' or ')}`);
    else if (newTypes.some((t) => !accepts(oldTypes, t))) add(wider, target, `type${label} changed from ${oldTypes.join(' or ')} to ${newTypes.join(' or ')}`);
  } else if (oldTypes || newTypes) add('review', target, `type${label} changed from ${oldTypes?.join(' or ') ?? 'any'} to ${newTypes?.join(' or ') ?? 'any'}`);

  if (old.enum && now.enum) {
    const removed = old.enum.filter((v: unknown) => !now.enum.some((w: unknown) => same(v, w)));
    const added = now.enum.filter((v: unknown) => !old.enum.some((w: unknown) => same(v, w)));
    if (removed.length) add(narrower, target, `no longer allows ${list(removed)}${label}`);
    if (added.length) add(wider, target, `now allows ${list(added)}${label}`);
  } else if (now.enum) add(narrower, target, `now only allows ${list(now.enum)}${label}`);
  else if (old.enum) add(wider, target, `now allows any value${label}`);

  for (const [key, sign] of [['minimum', 1], ['minLength', 1], ['minItems', 1], ['maximum', -1], ['maxLength', -1], ['maxItems', -1]] as const) {
    if (old[key] === now[key]) continue;
    const unlimited = sign === 1 ? -Infinity : Infinity;
    const stricter = ((now[key] ?? unlimited) - (old[key] ?? unlimited)) * sign > 0;
    add(stricter ? narrower : wider, target, `${key}${label} changed from ${old[key] ?? 'none'} to ${now[key] ?? 'none'}`);
  }

  const [oldProps, newProps] = [old.properties ?? {}, now.properties ?? {}];
  const [oldRequired, newRequired] = [new Set<string>(old.required), new Set<string>(now.required)];
  for (const name of new Set([...Object.keys(oldProps), ...Object.keys(newProps)])) {
    const where = `${target} > ${name}`;
    const [a, b] = [own(oldProps, name), own(newProps, name)];
    if (a && !b) add('breaking', where, `was removed${label}`);
    else if (!a && b) add(side === 'input' && newRequired.has(name) ? 'breaking' : 'safe', where, `was added${label}${newRequired.has(name) && side === 'input' ? ' and is required' : ''}`);
    else if (a && b) {
      if (!oldRequired.has(name) && newRequired.has(name)) add(narrower, where, `is now required${label}`);
      if (oldRequired.has(name) && !newRequired.has(name)) add(wider, where, `is now optional${label}`);
      compareSchema(a as Json, b as Json, side, where, add);
    }
  }

  if (isObject(old.items) && isObject(now.items)) compareSchema(old.items, now.items, side, `${target}[]`, add);
  else if (!same(old.items, now.items)) add('review', target, `items${label} changed`);

  if (!same(old.additionalProperties, now.additionalProperties)) {
    const closed = now.additionalProperties === false;
    add(closed ? narrower : 'review', target, closed ? `no longer allows other fields${label}` : `rules for other fields${label} changed`);
  }
  const other = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => !COMPARED.has(key) && !same(old[key], now[key]));
  if (other.length) add('review', target, `${other.join(', ')}${label} changed, which cannot be judged automatically`);
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = <T>(record: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined);
const types = (schema: Json): string[] | undefined => (schema.type === undefined ? undefined : [schema.type].flat());
const accepts = (allowed: string[], type: string) => allowed.includes(type) || (type === 'integer' && allowed.includes('number'));
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const list = (values: unknown[]) => values.map((v) => JSON.stringify(v)).join(', ');
const quote = (text: string | undefined) => (text === undefined ? 'nothing' : JSON.stringify(text.length > 120 ? `${text.slice(0, 120)}…` : text));

function sortKeys(value: any): any {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}
