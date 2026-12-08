/** Computing the BLAKE3 reuse key that identifies one cached clause verdict. */
import { Option } from 'effect';
import { type Clause, hashText, type ReceiptEntry } from '../../contracts/index.mts';

/** Model pair that participates in a reading-settled clause's verdict key. */
type ReadingModels = Readonly<{
  examiner: string;
  keeper: string;
}>;

/** Input of `buildVerdictKey`. */
type BuildVerdictKeyInput = Readonly<{
  clause: Clause;
  entry: ReceiptEntry;
  governed: string;
  reading: Option.Option<ReadingModels>;
}>;

type FormatValueInput = Readonly<{ value: unknown }>;
type FormatRecordInput = Readonly<{ formatChild: (input: FormatValueInput) => string; record: object }>;
type ReadModelsInput = Readonly<{ reading: Option.Option<ReadingModels> }>;

// oxlint-disable-next-line max-params -- Array.toSorted comparator requires two parameters.
function compareEntryKeys(left: readonly [string, unknown], right: readonly [string, unknown]): number {
  if (left[0] < right[0]) {
    return -1;
  }

  if (left[0] > right[0]) {
    return 1;
  }

  return 0;
}

function formatRecordCompact({ formatChild, record }: FormatRecordInput): string {
  const entries = Object.entries(record).filter((entry) => entry[1] !== undefined);
  // oxlint-disable-next-line max-params -- Array.toSorted comparator requires two parameters.
  const sorted = entries.toSorted((left, right) => compareEntryKeys(left, right));

  const fields = sorted.map(([key, child]) => {
    const encodedKey = JSON.stringify(key);
    const encodedValue = formatChild({ value: child });

    return `${encodedKey}:${encodedValue}`;
  });

  return `{${fields.join(',')}}`;
}

const PRIMITIVE_TYPES: ReadonlySet<string> = new Set(['boolean', 'number', 'string']);

function formatPrimitiveCompact({ value }: FormatValueInput): string {
  if (PRIMITIVE_TYPES.has(typeof value)) {
    return JSON.stringify(value);
  }

  return 'null';
}

function formatCompactJson({ value }: FormatValueInput): string {
  if (value === null || typeof value !== 'object') {
    return formatPrimitiveCompact({ value });
  }

  if (Array.isArray(value)) {
    const items = value.map((item) => formatCompactJson({ value: item }));

    return `[${items.join(',')}]`;
  }

  return formatRecordCompact({ formatChild: formatCompactJson, record: value });
}

function readModelPair({ reading }: ReadModelsInput): readonly [string, string] {
  if (Option.isSome(reading)) {
    return [reading.value.keeper, reading.value.examiner];
  }

  return ['', ''];
}

/**
 * Computes the BLAKE3 reuse key for a clause verdict: sentence hash, canonical JSON of its receipt entry, hash of the
 * contract's governed files, and (for reading-settled clauses) the keeper and examiner model ids.
 */
export function buildVerdictKey({ clause, entry, governed, reading }: BuildVerdictKeyInput): string {
  const canonical = formatCompactJson({ value: entry });
  const sentenceHash = hashText({ text: clause.sentence });
  const [keeper, examiner] = readModelPair({ reading });
  const joined = [sentenceHash, canonical, governed, keeper, examiner].join('\0');

  return hashText({ text: joined });
}
