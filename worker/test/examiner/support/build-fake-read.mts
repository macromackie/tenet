/** A fake project read tool for the examiner tests. */

import { Result, Schema } from 'effect';
import type { Tool } from '../../../protocol/index.mts';
import { CHECK_PATH, CHECK_SECRET, GOVERNED, RECEIPT_PATH, SOURCE } from './constants.mts';

/** The fake read tool and every path it was asked for. */
export type FakeRead = { readonly paths: readonly string[]; readonly read: Tool };

type ExecuteInput = { readonly arguments: unknown };

/** The files of the fake project, by path from the project root. */
const FILES: ReadonlyMap<string, string> = new Map([
  [CHECK_PATH, CHECK_SECRET],
  [GOVERNED, SOURCE],
  [RECEIPT_PATH, '{"schema":"tenet.receipt/1"}'],
]);

/** The arguments of the fake read tool. */
const ReadArguments = Schema.Struct({ path: Schema.String });

const decodeReadArguments = Schema.decodeUnknownResult(ReadArguments, { onExcessProperty: 'error' });

/** Builds a read tool that returns a file of the fake project by its `path`, and records every path it serves. */
export function buildFakeRead(): FakeRead {
  const paths: string[] = [];

  async function execute({ arguments: toolArguments }: ExecuteInput): Promise<unknown> {
    const decoded = decodeReadArguments(toolArguments);
    const { path } = Result.getOrThrow(decoded);

    paths.push(path);

    const text = FILES.get(path) ?? `no file at ${path}`;

    return await Promise.resolve(text);
  }

  const parameters = {
    additionalProperties: false,
    properties: { path: { description: 'A path from the project root.', type: 'string' } },
    required: ['path'],
    type: 'object',
  };

  return { paths, read: { description: 'Read one project file.', execute, name: 'read', parameters } };
}
