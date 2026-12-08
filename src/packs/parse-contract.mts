/** Reading a pack's `CONTRACT.md`: its frontmatter, its title and its clauses with their `Check:` lines. */
import { Option } from 'effect';
import { deriveClauseId } from '../protocol/index.mts';
import type { PackClause } from './types.mts';

/** Input of `parseContract`. `text` is the document as sync writes it, with its `pack` key. */
type ParseContractInput = { readonly text: string };

/** The parts of a pack document the exam needs. */
type ParsedContract = {
  readonly clauses: readonly PackClause[];
  readonly description: string;
  readonly governs: readonly string[];
  readonly title: string;
};

const FENCE = '---';
const CLAUSE_HEADING = '## ';
const TITLE_HEADING = '# ';
const LIST_ITEM = '  - ';
const DESCRIPTION_KEY = 'description:';
const GOVERNS_KEY = 'governs:';
const CHECK_LINE = /^Check: `(?<command>[^`]+)`$/v;
const QUOTED = /^".*"$/v;

type LinesInput = { readonly lines: readonly string[] };

type ReadClauseInput = LinesInput & { readonly end: number; readonly start: number };

type ReadValueInput = { readonly key: string; readonly line: string };

/** The value of a frontmatter line after its key or list marker, unquoted when written as a JSON string. */
function readValue({ key, line }: ReadValueInput): string {
  const value = line.slice(key.length).trim();

  if (QUOTED.test(value)) {
    const parsed: unknown = JSON.parse(value);

    if (typeof parsed === 'string') {
      return parsed;
    }
  }

  return value;
}

/** Input of `readFrontmatter`: the lines of the contract document. */
type ReadFrontmatterInput = LinesInput;

/** The lines of the frontmatter, between the two fences. */
function readFrontmatter({ lines }: ReadFrontmatterInput): readonly string[] {
  const close = lines.indexOf(FENCE, 1);

  return lines.slice(1, close);
}

type ReadListItemsInput = LinesInput & { readonly start: number };

/** The list items from `start`, up to the first line that is not one. */
function readListItems({ lines, start }: ReadListItemsInput): readonly string[] {
  const items: string[] = [];

  for (const line of lines.slice(start)) {
    if (!line.startsWith(LIST_ITEM)) {
      break;
    }

    const value = readValue({ key: LIST_ITEM, line });

    items.push(value);
  }

  return items;
}

/** Input of `readKeys`: the lines of the contract document. */
type ReadKeysInput = LinesInput;

/** The `description` and `governs` keys of the frontmatter. `governs` is one glob or a list. */
function readKeys({ lines }: ReadKeysInput): Pick<ParsedContract, 'description' | 'governs'> {
  const front = readFrontmatter({ lines });
  const describing = front.find((line) => line.startsWith(DESCRIPTION_KEY)) ?? DESCRIPTION_KEY;
  const description = readValue({ key: DESCRIPTION_KEY, line: describing });
  const governsAt = front.findIndex((line) => line.startsWith(GOVERNS_KEY));
  const items = readListItems({ lines: front, start: governsAt + 1 });

  if (items.length > 0) {
    return { description, governs: items };
  }

  const inline = front[governsAt] ?? GOVERNS_KEY;
  const glob = readValue({ key: GOVERNS_KEY, line: inline });

  return { description, governs: [glob] };
}

/** Input of `readCheck`: the lines of the contract document. */
type ReadCheckInput = LinesInput;

/** The argv of the clause's `Check:` line, or none for a reading clause. */
function readCheck({ lines }: ReadCheckInput): PackClause['check'] {
  const commands = lines.map((line) => CHECK_LINE.exec(line)?.groups?.['command']);
  const found = commands.find((match) => match !== undefined);
  const command = Option.fromUndefinedOr(found);

  return Option.map(command, (text) => text.split(' '));
}

/** One clause from its heading line to the line before the next heading. */
function readClause({ end, lines, start }: ReadClauseInput): PackClause {
  const heading = lines[start] ?? '';
  const sentence = heading.slice(CLAUSE_HEADING.length).trim();
  const body = lines.slice(start + 1, end);
  const sourceAt = body.findIndex((line) => line.trim().length > 0);
  const prose = body.slice(sourceAt + 1).join('\n').trim();
  const check = readCheck({ lines: body });
  const id = deriveClauseId({ sentence });

  return { check, id, line: start + 1, prose, sentence, source: { type: 'pack' } };
}

/** Parses a pack document. Pack documents have no code fences, so every `## ` line is a clause heading. */
export function parseContract({ text }: ParseContractInput): ParsedContract {
  const lines = text.split('\n');
  const starts = [...lines.keys()].filter((index) => lines[index]?.startsWith(CLAUSE_HEADING) === true);
  const bounds = starts.map((start) => ({ end: starts.find((next) => next > start) ?? lines.length, start }));
  const clauses = bounds.map(({ end, start }) => readClause({ end, lines, start }));
  const titleLine = lines.find((line) => line.startsWith(TITLE_HEADING)) ?? TITLE_HEADING;
  const keys = readKeys({ lines });

  return { clauses, ...keys, title: titleLine.slice(TITLE_HEADING.length).trim() };
}
