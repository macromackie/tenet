import { open } from 'node:fs/promises';
import type { Isolated } from '../../protocol/index.mts';

/** Input of the output reader. */
type ReadOutputTailInput = Readonly<{ file: string; maxBytes: number }>;

/** The kept output of a run, in the fields of `Isolated` that report it. */
export type OutputTail = Pick<Isolated, 'output' | 'truncated'>;

type TrimCutInput = Readonly<{ isTruncated: boolean; text: string }>;

const CONTROL_CHARS = /[\p{Cc}--[\n\t]]/gv;
const LEADING_REPLACEMENTS = /^�+/v;

/** Input of `readLastBytes`: the output file and the byte cap, as for `readOutputTail`. */
type ReadLastBytesInput = ReadOutputTailInput;

async function readLastBytes({ file, maxBytes }: ReadLastBytesInput): Promise<Readonly<{ bytes: Buffer; size: number }>> {
  const handle = await open(file, 'r');

  try {
    const { size } = await handle.stat();
    const length = Math.min(size, maxBytes);
    const bytes = Buffer.alloc(length);

    await handle.read({ buffer: bytes, length, position: size - length });

    return { bytes, size };
  } finally {
    await handle.close();
  }
}

/** A cut can land inside a character, which decodes to replacement characters at the start. */
function trimCut({ isTruncated, text }: TrimCutInput): string {
  if (isTruncated) {
    return text.replace(LEADING_REPLACEMENTS, '');
  }

  return text;
}

/** Read the last `maxBytes` of a run's output, with control characters other than newline and tab removed. */
export async function readOutputTail({ file, maxBytes }: ReadOutputTailInput): Promise<OutputTail> {
  const { bytes, size } = await readLastBytes({ file, maxBytes });
  const isTruncated = size > maxBytes;
  const text = bytes.toString('utf-8');

  const whole = trimCut({ isTruncated, text });

  return { output: whole.replaceAll(CONTROL_CHARS, ''), truncated: isTruncated };
}
