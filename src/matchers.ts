import { expect } from 'vitest';
import { matchers } from './matcher-functions.js';

interface RigMatchers<R> {
  /** The tool call worked. */
  toSucceed(): R;
  /** The tool call failed, optionally with this text in its message. */
  toFailWith(message?: string | RegExp): R;
  /** The server has this tool. Use with `await`. */
  toHaveTool(name: string): Promise<void>;
  /** No errors from `audit` or `probe`. Pass `'warning'` to allow no warnings either. */
  toHaveNoIssues(level?: 'error' | 'warning'): R;
}

declare module 'vitest' {
  // The type parameters must match Vitest's own declaration exactly.
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> extends RigMatchers<R> {}
}

expect.extend(matchers as any);

export { matchers };
