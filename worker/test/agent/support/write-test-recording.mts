/** Writes one recording where the runtime looks for a job's recording. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type KeyedRequest, readRecordingFile } from '../../../agent/index.mts';

/** One recorded tool call. */
export type TestCall = { readonly arguments: object; readonly tool: string };

/** A recorded turn as a test writes it. */
export type TestTurn = { readonly calls?: readonly TestCall[]; readonly text?: string };

/** Input of `writeTestRecording`. `ordinal` numbers identical requests, from 0. */
export type WriteTestRecordingInput = {
  readonly folder: string;
  readonly input: KeyedRequest;
  readonly ordinal?: number;
  readonly turns: readonly TestTurn[];
};

/** Writes the recording of the job `input` and returns its path. */
export async function writeTestRecording({ folder, input, ordinal = 0, turns }: WriteTestRecordingInput): Promise<string> {
  const file = readRecordingFile({ folder, input, ordinal });
  const directory = dirname(file);
  const text = JSON.stringify({ model: 'test/model', turns });

  await mkdir(directory, { recursive: true });
  await writeFile(file, text, 'utf-8');

  return file;
}
