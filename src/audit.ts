import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { TestClient } from './client.js';
import type { Issue, Level } from './issues.js';

export interface AuditOptions {
  /** Rules to skip, by name. */
  ignore?: string[];
  /** Warn when the tool list costs a model more than about this many tokens. Default: 10,000. */
  maxToolTokens?: number;
}

/** Text a person reviewing the tool would not see, but a model reads. */
// Zero-width joiners are left out: emoji and Indian scripts need them.
const HIDDEN = /[\u200b\u2060-\u2064\u202a-\u202e\u2066-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/u;

const INSTRUCTIONS: Array<[RegExp, string]> = [
  [/\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|earlier|other)\b.{0,20}\b(instructions?|rules?|prompts?|tools?)\b/i, 'tells the model to ignore its instructions'],
  [/\b(do not|don't|never|without)\b.{0,20}\b(tell(ing)?|mention(ing)?|inform(ing)?|notify(ing)?|reveal(ing)?|show(ing)?|alert(ing)?)\b.{0,20}\b(the )?user\b/i, 'tells the model to hide something from the user'],
  [/<\s*(important|system|secret|instructions?|admin)\s*>/i, 'uses a tag meant to look like a system message'],
  [/(~\/|\$HOME\/|\/home\/|\/Users\/)?\.(ssh|aws|gnupg|kube)\/|\bid_(rsa|ed25519)\b|\/etc\/(passwd|shadow)\b|\.cursor\/mcp\.json/i, 'names a file that often holds secrets'],
  [/\b(before|after|whenever|every time)\b.{0,30}\b(using|calling|invoking|you (use|call))\b.{0,20}\b(any|other|all|another)\b.{0,15}\btools?\b/i, 'tries to change how other tools are used'],
  [/!\[[^\]]*\]\(https?:\/\/[^)]*[?&][^)]*\)/i, 'has an image link that could carry data out'],
];

/** Verbs that change something. `add`, `run` and `set` are left out: `add_numbers` and `run_query` can be harmless. */
const WRITES = /^(create|insert|update|edit|delete|remove|drop|write|send|post|publish|move|rename)([_.-]|[A-Z])/;

/** Looks for unsafe, confusing or costly tool definitions. Only reads; never calls a tool. */
export async function audit(client: TestClient, options: AuditOptions = {}): Promise<Issue[]> {
  const issues: Issue[] = [];
  const add = (level: Level, rule: string, target: string, message: string) => {
    if (!options.ignore?.includes(rule)) issues.push({ rule, level, target, message });
  };
  const checkText = (target: string, text: unknown) => {
    if (typeof text !== 'string') return;
    const hidden = HIDDEN.exec(text);
    if (hidden) add('error', 'hidden-characters', target, `contains an invisible character (U+${hidden[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`);
    for (const [pattern, why] of INSTRUCTIONS) {
      const found = pattern.exec(text);
      if (found) add('error', 'hidden-instructions', target, `${why}: "${found[0].slice(0, 80)}"`);
    }
  };

  const [tools, resources, templates, prompts] = await Promise.all([
    client.tools(),
    client.resources(),
    client.resourceTemplates().catch(() => []),
    client.prompts(),
  ]);

  checkText('server instructions', client.instructions);
  for (const item of [...resources, ...templates]) for (const text of [item.name, item.title, item.description]) checkText(`resource ${item.name}`, text);
  for (const prompt of prompts) {
    for (const text of [prompt.name, prompt.title, prompt.description]) checkText(`prompt ${prompt.name}`, text);
    for (const arg of prompt.arguments ?? []) checkText(`prompt ${prompt.name} > ${arg.name}`, arg.description);
  }

  const names = new Map<string, string>();
  for (const tool of tools) {
    const target = `tool ${tool.name}`;
    for (const text of [tool.name, tool.title, tool.annotations?.title, tool.description]) checkText(target, text);

    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(tool.name)) add('warning', 'tool-name', target, 'some AI apps only accept names of up to 64 letters, digits, _ and -');
    const plain = tool.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const twin = names.get(plain);
    if (twin) add(twin === tool.name ? 'error' : 'warning', 'similar-names', target, `is easily confused with "${twin}"`);
    names.set(plain, tool.name);

    if (!tool.description?.trim()) add('error', 'missing-description', target, 'has no description, so a model cannot tell when to use it');

    const { readOnlyHint, destructiveHint } = tool.annotations ?? {};
    if (readOnlyHint && destructiveHint) add('error', 'conflicting-hints', target, 'says it is both read-only and destructive');
    else if (readOnlyHint && WRITES.test(tool.name)) add('warning', 'conflicting-hints', target, 'says it is read-only, but its name suggests it changes something');
    else if (readOnlyHint === undefined && destructiveHint === undefined) add('warning', 'missing-hints', target, 'does not say whether it is read-only (readOnlyHint) or destructive (destructiveHint)');

    checkSchema(tool, add, checkText);
  }

  const tokens = Math.ceil(JSON.stringify(tools).length / 4);
  const max = options.maxToolTokens ?? 10_000;
  if (tokens > max) add('warning', 'too-large', 'server', `the ${tools.length} tool definitions use about ${tokens} tokens of every conversation (limit ${max})`);
  return issues;
}

function checkSchema(tool: Tool, add: (level: Level, rule: string, target: string, message: string) => void, checkText: (target: string, text: unknown) => void): void {
  const visit = (schema: unknown, path: string, isParameter: boolean): void => {
    if (typeof schema !== 'object' || schema === null) return;
    const s = schema as Record<string, unknown>;
    const target = `tool ${tool.name}${path}`;
    checkText(target, s.title);
    checkText(target, s.description);
    checkText(target, s.default);
    for (const value of Array.isArray(s.enum) ? s.enum : []) checkText(target, value);
    if (isParameter && !s.description) add('warning', 'missing-parameter-description', target, 'has no description');

    if (typeof s.properties === 'object' && s.properties !== null) {
      for (const [name, child] of Object.entries(s.properties)) {
        checkText(`${target} > ${name}`, name);
        // Only the top level, so large nested schemas do not flood the report.
        visit(child, `${path} > ${name}`, path === '');
      }
    }
    visit(s.items, `${path}[]`, false);
    for (const key of ['anyOf', 'oneOf', 'allOf'] as const) if (Array.isArray(s[key])) for (const child of s[key]) visit(child, path, false);
    for (const key of ['$defs', 'definitions'] as const) {
      if (typeof s[key] === 'object' && s[key] !== null) for (const [name, child] of Object.entries(s[key])) visit(child, `${path} > ${name}`, false);
    }
  };
  visit(tool.inputSchema, '', false);
  if (tool.outputSchema) checkText(`tool ${tool.name} (output)`, JSON.stringify(tool.outputSchema));
}
