/** Reads a line range of one project file. */
import { readFile } from 'node:fs/promises';
import { formatLines } from './format-lines.mts';
import type { ToolFiles } from './open-tool-files.mts';

/** Input of `readProjectLines`. */
type ReadProjectLinesInput = {
  readonly endLine: number;
  readonly files: ToolFiles;
  readonly maxLines: number;
  readonly path: string;
  readonly startLine: number;
};

/** Returns lines `startLine` to `endLine`, 1-based and numbered, and at most `maxLines` of them. */
export async function readProjectLines({ endLine, files, maxLines, path, startLine }: ReadProjectLinesInput): Promise<string> {
  const file = await files.findFile({ path });
  const text = await readFile(file, 'utf-8');
  const lines = text.split('\n');
  const first = Math.max(1, startLine);
  const last = Math.min(lines.length, endLine, first + maxLines - 1);
  const picked = lines.slice(first - 1, last);
  const shown = formatLines({ first, lines: picked, prefix: '' });
  const range = `lines ${String(first)} to ${String(last)} of ${String(lines.length)}`;

  return [`${path}, ${range}`, ...shown].join('\n');
}
