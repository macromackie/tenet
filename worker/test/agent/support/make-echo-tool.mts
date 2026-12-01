/** A `read` tool that returns a fixed text and logs each call's arguments. */
import type { Tool } from '../../../protocol/index.mts';
import { CallLog } from './call-log.mts';

/** The tool and the log of its calls, as JSON. */
export type EchoTool = { readonly reads: CallLog<string>; readonly tool: Tool };

const ECHO_PARAMETERS = {
  additionalProperties: false,
  properties: { path: { type: 'string' } },
  required: ['path'],
  type: 'object',
} as const satisfies Tool['parameters'];

/** Creates a fresh tool with an empty log. */
export function makeEchoTool(): EchoTool {
  const reads = new CallLog<string>();

  async function execute(input: { readonly arguments: unknown }): Promise<string> {
    const given = JSON.stringify(input.arguments);

    reads.record(given);

    return await Promise.resolve('content of the file');
  }

  return { reads, tool: { description: 'Read a file.', execute, name: 'read', parameters: ECHO_PARAMETERS } };
}
