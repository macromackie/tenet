/** Writes the recording of one finished job, in the format replay reads. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { readRecordingFile, type ReadRecordingFileInput } from './read-recording-file.mts';

/** Recordings are indented for review. */
const INDENT = 2;

/** Input of `writeRecording`. */
type WriteRecordingInput = ReadRecordingFileInput & { readonly model: string; readonly turns: readonly AssistantMessage[] };

type RecordTurnInput = { readonly turn: AssistantMessage };

/** One turn as the recording keeps it. An empty text or an empty list of calls is left out. */
type RecordedTurn = { readonly calls?: readonly object[]; readonly text?: string };

function recordTurn({ turn }: RecordTurnInput): RecordedTurn {
  const text = turn.content.flatMap((block) => {
    if (block.type === 'text') {
      return [block.text];
    }

    return [];
  });

  const calls = turn.content.flatMap((block) => {
    if (block.type === 'toolCall') {
      return [{ arguments: block.arguments, tool: block.name }];
    }

    return [];
  });

  const joined = text.join('');

  return { ...(calls.length > 0 && { calls }), ...(joined.length > 0 && { text: joined }) };
}

/** Writes the job's recording file with its finished turns, oldest first. */
export async function writeRecording({ model, turns, ...where }: WriteRecordingInput): Promise<void> {
  const file = readRecordingFile(where);
  const recorded = turns.map((turn) => recordTurn({ turn }));
  const text = JSON.stringify({ model, turns: recorded }, null, INDENT);

  const folderPath = dirname(file);

  await mkdir(folderPath, { recursive: true });
  await writeFile(file, `${text}\n`, 'utf-8');
}
