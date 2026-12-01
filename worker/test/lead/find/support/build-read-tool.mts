/** A read tool for lead tests that records its calls. */

import type { Tool } from '../../../../protocol/index.mts';

/** A fake read tool and the arguments it was called with. */
export type FakeRead = { readonly calls: readonly unknown[]; readonly read: Tool };

/** Builds a `read` tool that answers every call with the text `file text`. */
export function buildReadTool(): FakeRead {
  const calls: unknown[] = [];

  async function execute(input: { readonly arguments: unknown }): Promise<unknown> {
    calls.push(input.arguments);

    return await Promise.resolve('file text');
  }

  return { calls, read: { description: 'Reads a project file.', execute, name: 'read', parameters: { type: 'object' } } };
}
