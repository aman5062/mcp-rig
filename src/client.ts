import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  CreateMessageRequestSchema,
  ElicitRequestSchema,
  LoggingMessageNotificationSchema,
  type CallToolResult,
  type CreateMessageRequest,
  type CreateMessageResult,
  type ElicitRequest,
  type ElicitResult,
  type GetPromptResult,
  type Prompt,
  type Resource,
  type ResourceTemplate,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';

/** The server to test. */
export type Target =
  /** A server object from version 1 or 2 of the MCP TypeScript SDK, tested in memory. */
  | { connect(transport: any): Promise<unknown> }
  /** A web handler, such as the result of `createMcpHandler`, called directly without a network. */
  | { fetch(request: Request): Response | Promise<Response> }
  /** A program to start. */
  | { command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
  /** A running server. */
  | { url: string | URL; headers?: Record<string, string> };

export interface ConnectOptions {
  /** Plays the model when the server asks for a completion (sampling). */
  onSample?: (request: CreateMessageRequest['params']) => CreateMessageResult | string | Promise<CreateMessageResult | string>;
  /** Plays the user when the server asks a question (elicitation). Return the answers, or `'decline'` or `'cancel'`. */
  onElicit?: (request: ElicitRequest['params']) => ElicitAnswer | Promise<ElicitAnswer>;
  /** Longest wait for any reply. Default: 10,000. */
  timeoutMs?: number;
}

export type ElicitAnswer = NonNullable<ElicitResult['content']> | 'decline' | 'cancel';

/** A tool's reply, with shortcuts to the parts tests usually check. */
export class ToolReply<T = any> {
  constructor(readonly raw: CallToolResult) {}

  get isError(): boolean {
    return this.raw.isError === true;
  }

  get content(): CallToolResult['content'] {
    return this.raw.content ?? [];
  }

  /** All text parts, joined by line breaks. */
  get text(): string {
    return this.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  }

  /** The structured result, or the text read as JSON. */
  get data(): T {
    if (this.raw.structuredContent !== undefined) return this.raw.structuredContent as T;
    try {
      return JSON.parse(this.text) as T;
    } catch {
      throw new Error(`The reply has no structured content and its text is not JSON: ${this.text.slice(0, 200)}`);
    }
  }
}

export class TestClient {
  /** Log messages the server has sent. */
  readonly logs: Array<{ level: string; data: unknown; logger?: string }> = [];

  /** @internal */
  constructor(
    /** The SDK client underneath, for anything not covered here. */
    readonly client: Client,
    readonly timeoutMs: number,
    private readonly stop: () => Promise<unknown>,
    private readonly errorOutput: () => string,
  ) {}

  /** Instructions the server gives to the model. */
  get instructions(): string | undefined {
    return this.client.getInstructions();
  }

  /** What a started program has written to stderr. */
  get stderr(): string {
    return this.errorOutput();
  }

  tools(): Promise<Tool[]> {
    return this.list('tools', async (cursor) => {
      const page = await this.client.listTools(cursor, this.wait);
      return [page.tools, page.nextCursor];
    });
  }

  async tool(name: string): Promise<Tool> {
    const tools = await this.tools();
    const tool = tools.find((t) => t.name === name);
    if (!tool) throw new Error(`There is no tool called "${name}". Tools: ${tools.map((t) => t.name).join(', ') || 'none'}`);
    return tool;
  }

  /** Calls a tool. A tool that fails gives a reply with `isError`, in both SDK versions. */
  async call<T = any>(name: string, args: Record<string, unknown> = {}, options: { timeoutMs?: number } = {}): Promise<ToolReply<T>> {
    const timeout = options.timeoutMs ?? this.timeoutMs;
    return new ToolReply<T>((await this.client.callTool({ name, arguments: args }, undefined, { timeout })) as CallToolResult);
  }

  resources(): Promise<Resource[]> {
    return this.list('resources', async (cursor) => {
      const page = await this.client.listResources(cursor, this.wait);
      return [page.resources, page.nextCursor];
    });
  }

  resourceTemplates(): Promise<ResourceTemplate[]> {
    return this.list('resources', async (cursor) => {
      const page = await this.client.listResourceTemplates(cursor, this.wait);
      return [page.resourceTemplates, page.nextCursor];
    });
  }

  /** Reads a resource and returns its text, or base64 for binary data. */
  async read(uri: string): Promise<string> {
    const { contents } = await this.client.readResource({ uri }, this.wait);
    return contents.map((c) => ('text' in c ? c.text : c.blob)).join('\n');
  }

  prompts(): Promise<Prompt[]> {
    return this.list('prompts', async (cursor) => {
      const page = await this.client.listPrompts(cursor, this.wait);
      return [page.prompts, page.nextCursor];
    });
  }

  prompt(name: string, args: Record<string, string> = {}): Promise<GetPromptResult> {
    return this.client.getPrompt({ name, arguments: args }, this.wait);
  }

  async close(): Promise<void> {
    await this.client.close();
    await this.stop();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  private get wait() {
    return { timeout: this.timeoutMs };
  }

  private async list<T>(kind: 'tools' | 'resources' | 'prompts', page: (cursor?: { cursor: string }) => Promise<[T[], string | undefined]>): Promise<T[]> {
    if (!this.client.getServerCapabilities()?.[kind]) return [];
    const all: T[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const [items, next] = await page(cursor === undefined ? undefined : { cursor });
      all.push(...items);
      if (next !== undefined && seen.has(next)) throw new Error(`The server keeps returning the same page of ${kind}`);
      if (next !== undefined) seen.add(next);
      cursor = next;
    } while (cursor !== undefined);
    return all;
  }
}

/** Connects a test client to a server. Close it when the test ends, or use `await using`. */
export async function connect(target: Target, options: ConnectOptions = {}): Promise<TestClient> {
  const { onSample, onElicit, timeoutMs = 10_000 } = options;
  const client = new Client(
    { name: 'mcp-rig', version: '0.1.0' },
    { capabilities: { ...(onSample ? { sampling: {} } : {}), ...(onElicit ? { elicitation: {} } : {}) } },
  );

  if (onSample) {
    client.setRequestHandler(CreateMessageRequestSchema, async ({ params }) => {
      const answer = await onSample(params);
      return typeof answer === 'string' ? { model: 'mcp-rig', role: 'assistant' as const, content: { type: 'text' as const, text: answer } } : answer;
    });
  }
  if (onElicit) {
    client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
      const answer = await onElicit(params);
      return typeof answer === 'string' ? { action: answer } : { action: 'accept' as const, content: answer };
    });
  }

  let errorOutput = '';
  let stop: () => Promise<unknown> = async () => {};
  let transport: Transport;

  if ('connect' in target) {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await target.connect(serverSide);
    transport = clientSide;
  } else if ('command' in target) {
    const { command, args = [], env, cwd } = target;
    const stdio = new StdioClientTransport({ command, args, stderr: 'pipe', ...(env ? { env } : {}), ...(cwd ? { cwd } : {}) });
    stdio.stderr?.on('data', (data) => (errorOutput = (errorOutput + data).slice(-20_000)));
    transport = stdio;
  } else if ('url' in target) {
    transport = new StreamableHTTPClientTransport(new URL(target.url), { requestInit: { headers: target.headers ?? {} } }) as Transport;
  } else {
    transport = new StreamableHTTPClientTransport(new URL('http://mcp-rig.local/mcp'), {
      fetch: async (url, init) => target.fetch(new Request(url, init)),
    }) as Transport;
  }

  const rig = new TestClient(client, timeoutMs, () => stop(), () => errorOutput);
  client.setNotificationHandler(LoggingMessageNotificationSchema, ({ params }) => {
    rig.logs.push({ level: params.level, data: params.data, ...(params.logger ? { logger: params.logger } : {}) });
  });

  try {
    await client.connect(transport, { timeout: timeoutMs });
  } catch (error) {
    await transport.close().catch(() => {});
    const detail = errorOutput.trim();
    throw new Error(`Could not connect to the server: ${(error as Error).message}${detail ? `\n${detail}` : ''}`, { cause: error });
  }
  return rig;
}
