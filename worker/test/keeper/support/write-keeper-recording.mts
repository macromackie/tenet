/** Writes a test's recording of a keeper job where the runtime will look for it. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { readRecordingFile } from '../../../agent/index.mts';
import type { AgentInput } from '../../../protocol/index.mts';
import type { KeeperRecording } from './write-recordings.mts';

/** Input of `writeKeeperRecording`. */
export type WriteKeeperRecordingInput = {
  readonly folder: string;
  readonly input: AgentInput;
  readonly recordings: readonly KeeperRecording[];
};

/**
 * Writes the recording given for this job's contract and job name, if any. The file name hashes the request, and only
 * the keeper builds the request, so the recording is written when the keeper hands the job to the runtime. Keeper tests
 * never repeat a request, so the ordinal is 0.
 */
export async function writeKeeperRecording({ folder, input, recordings }: WriteKeeperRecordingInput): Promise<void> {
  const recording = recordings.find((entry) => `keepers/${entry.contract}` === input.conversation && entry.job === input.job);

  if (recording === undefined) {
    return;
  }

  const file = readRecordingFile({ folder, input, ordinal: 0 });
  const directory = dirname(file);
  const text = JSON.stringify({ model: 'test/model', turns: recording.turns });

  await mkdir(directory, { recursive: true });
  await writeFile(file, text, 'utf-8');
}
