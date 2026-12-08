/** Writing the `[pack]` `use` line into `tenet.toml` without changing any other byte of the file. */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { buildSyncError } from './build-sync-error.mts';
import { CONFIG_FILE, NOT_FOUND } from './constants.mts';
import { readConfigText } from './parse/index.mts';
import type { ConfigChange, PackSyncError } from './types.mts';

const PACK_HEADERS: ReadonlySet<string> = new Set(['[pack]', '["pack"]', "['pack']"]);
const WHITESPACE = /\s+/gv;

type InsertUseInput = { readonly existing: string; readonly line: string };
type WritePackTableInput = { readonly root: string; readonly uses: readonly string[] };
type FormatUseLineInput = { readonly uses: readonly string[] };
type TextInput = { readonly text: string };
type LineInput = { readonly line: string };
type FindLineEndInput = { readonly start: number; readonly text: string };
type SpliceLineInput = InsertUseInput & { readonly offset: number };
type PlanWriteInput = { readonly existing: Option.Option<string>; readonly line: string };

/** Format `use = ["a@1", "b@1"]\n` matching TOML array formatting. */
function formatUseLine({ uses }: FormatUseLineInput): string {
  const items = uses.map((value) => JSON.stringify(value)).join(', ');

  return `use = [${items}]\n`;
}

/** Find the exclusive end offset of the line starting at `start`. */
function findLineEnd({ start, text }: FindLineEndInput): number {
  const newline = text.indexOf('\n', start);

  if (newline === NOT_FOUND) {
    return text.length;
  }

  return newline + 1;
}

/** Split text into lines keeping each trailing `\n` attached to its line. */
function splitLinesInclusive({ text }: TextInput): readonly string[] {
  const lines: string[] = [];
  let start = 0;

  while (start < text.length) {
    const end = findLineEnd({ start, text });
    const slice = text.slice(start, end);

    lines.push(slice);

    start = end;
  }

  return lines;
}

/** Normalize one line's header text by stripping `#` comments and all whitespace. */
function normalizeHeader({ line }: LineInput): string {
  const hash = line.indexOf('#');

  if (hash === NOT_FOUND) {
    return line.replaceAll(WHITESPACE, '');
  }

  return line.slice(0, hash).replaceAll(WHITESPACE, '');
}

/** Choose the separator placed before a newly appended `[pack]` table. */
function pickTableSeparator({ text }: TextInput): string {
  if (text.length === 0) {
    return '';
  }

  if (text.endsWith('\n')) {
    return '\n';
  }

  return '\n\n';
}

/** Insert `line` right after `offset` in `existing`, adding a newline before it when needed. */
function insertLine({ existing, line, offset }: SpliceLineInput): string {
  const head = existing.slice(0, offset);
  const tail = existing.slice(offset);

  if (head.endsWith('\n')) {
    return `${head}${line}${tail}`;
  }

  return `${head}\n${line}${tail}`;
}

/** Insert `line` under an existing `[pack]` header or append a new `[pack]` table at the end. */
function insertUseLine({ existing, line }: InsertUseInput): string {
  let offset = 0;

  for (const written of splitLinesInclusive({ text: existing })) {
    offset += written.length;

    const header = normalizeHeader({ line: written });

    if (PACK_HEADERS.has(header)) {
      return insertLine({ existing, line, offset });
    }
  }

  const separator = pickTableSeparator({ text: existing });

  return `${existing}${separator}[pack]\n${line}`;
}

/** Map a write error on `tenet.toml` into a `PackSyncError`. */
function handleConfigWriteError(error: unknown): PackSyncError {
  if (error instanceof Error) {
    return buildSyncError({ problem: { message: error.message, path: CONFIG_FILE } });
  }

  return buildSyncError({ problem: { message: 'cannot write tenet.toml', path: CONFIG_FILE } });
}

/** Build the next `tenet.toml` text and change status from its prior contents. */
function planPackWrite({ existing, line }: PlanWriteInput): { readonly change: ConfigChange; readonly text: string } {
  if (Option.isNone(existing)) {
    return { change: 'created', text: `[pack]\n${line}` };
  }

  const text = insertUseLine({ existing: existing.value, line });

  return { change: 'updated', text };
}

/** Write `use = [...]` into `tenet.toml` at `root`, preserving every other byte of the file. */
export async function writePackTable({ root, uses }: WritePackTableInput): Promise<ConfigChange> {
  const line = formatUseLine({ uses });
  const disk = join(root, CONFIG_FILE);
  const reading = readConfigText({ disk });
  const existing = await Effect.runPromise(reading);
  const { change, text } = planPackWrite({ existing, line });

  async function tryWrite(): Promise<void> {
    await writeFile(disk, text, 'utf-8');
  }

  const writing = Effect.tryPromise({ catch: handleConfigWriteError, try: tryWrite });

  await Effect.runPromise(writing);

  return change;
}
