/** Reads the recording of one job from a replay folder. */
import { readFile } from 'node:fs/promises';
import { Option } from 'effect';
import type { AgentFailure } from '../../protocol/index.mts';
import { readIfPresent } from '../read-if-present.mts';
import { decodeRecording, type ReplaySource } from '../session/index.mts';
import { readRecordingFile, type ReadRecordingFileInput } from './read-recording-file.mts';

/** Input of `readRecording`. */
type ReadRecordingInput = ReadRecordingFileInput;

/** A recording, or the `replay_missing` failure that names its file. */
type ReadRecordingResult = { readonly failure: AgentFailure } | { readonly source: ReplaySource };

/** Reads the job's recording file. A missing or malformed file fails with a message that names it. */
export async function readRecording(input: ReadRecordingInput): Promise<ReadRecordingResult> {
  const file = readRecordingFile(input);
  const reading = readFile(file, 'utf-8');
  const text = await readIfPresent({ reading });

  if (Option.isNone(text)) {
    return { failure: { kind: 'replay_missing', message: `no recording at ${file}` } };
  }

  const recording = decodeRecording(text.value);

  if (Option.isNone(recording)) {
    return { failure: { kind: 'replay_missing', message: `the recording at ${file} is not in the recording format` } };
  }

  return { source: { file, recording: recording.value } };
}
