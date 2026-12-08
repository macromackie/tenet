/** Where the recording of one job lives in a record or replay folder. */
import { join } from 'node:path';
import { type KeyedRequest, readRequestDigest } from '../job-keys.mts';

/** Input of `readRecordingFile`. */
export type ReadRecordingFileInput = {
  readonly folder: string;
  readonly input: KeyedRequest;
  /** How many identical requests of this conversation came before this one in the run, from 0. */
  readonly ordinal: number;
};

/**
 * `<folder>/<conversation>/<job>/<digest>-<ordinal>.json`. Two jobs with one name get two files when they were asked
 * different things, and identical requests are told apart by their ordinal.
 */
export function readRecordingFile({ folder, input, ordinal }: ReadRecordingFileInput): string {
  const digest = readRequestDigest({ input });
  const name = `${digest}-${String(ordinal)}.json`;

  return join(folder, input.conversation, input.job, name);
}
