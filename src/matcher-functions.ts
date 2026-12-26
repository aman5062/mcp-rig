import type { TestClient, ToolReply } from './client.js';
import type { Issue } from './issues.js';

/** Works with any `expect` that has `extend`, including Jest's. */
export const matchers = {
  toSucceed(reply: ToolReply) {
    return { pass: !reply.isError, message: () => (reply.isError ? `Expected the tool to succeed, but it failed: ${reply.text}` : `Expected the tool to fail, but it replied: ${reply.text}`) };
  },

  toFailWith(reply: ToolReply, message?: string | RegExp) {
    const found = message === undefined || (typeof message === 'string' ? reply.text.includes(message) : message.test(reply.text));
    return {
      pass: reply.isError && found,
      message: () => {
        if (!reply.isError) return `Expected the tool to fail, but it replied: ${reply.text}`;
        return found ? `Expected the tool not to fail this way: ${reply.text}` : `Expected the error to contain ${message}, but it was: ${reply.text}`;
      },
    };
  },

  async toHaveTool(client: TestClient, name: string) {
    const names = (await client.tools()).map((t) => t.name);
    return { pass: names.includes(name), message: () => `Expected the server ${names.includes(name) ? 'not ' : ''}to have the tool "${name}". Tools: ${names.join(', ') || 'none'}` };
  },

  toHaveNoIssues(result: Issue[] | { issues: Issue[] }, level: 'error' | 'warning' = 'error') {
    const issues = (Array.isArray(result) ? result : result.issues).filter((i) => level === 'warning' || i.level === 'error');
    return { pass: issues.length === 0, message: () => (issues.length ? `Found ${issues.length} issue(s):\n${issues.map((i) => `  ${i.level} ${i.target}: ${i.message} (${i.rule})`).join('\n')}` : 'Expected issues, but found none') };
  },
};
