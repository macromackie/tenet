/** Canonical pretty-printed JSON rendering of a `Report`, with sorted keys and a trailing newline. */
import type { Report } from './model/index.mts';

const INDENT_STEP = 2;

/** Schema fields typed as IEEE-754 doubles (`f64`), formatted with `.0` when whole to match `serde_json`. */
const FLOAT_KEYS: ReadonlySet<string> = new Set(['budget_usd', 'catch_rate', 'cost_usd', 'script_share']);

type FormatNumberInput = { readonly isFloat: boolean; readonly value: number };
type FormatValueInput = { readonly depth: number; readonly isFloat: boolean; readonly value: unknown };
type FormatValue = (input: FormatValueInput) => string;

type FormatArrayInput = {
  readonly depth: number;
  readonly format: FormatValue;
  readonly items: readonly unknown[];
};

type FormatObjectInput = {
  readonly depth: number;
  readonly format: FormatValue;
  readonly record: object;
};

/** Input of `renderJson`. */
type RenderJsonInput = { readonly report: Report };

function formatNumber({ isFloat, value }: FormatNumberInput): string {
  if (!Number.isFinite(value)) {
    return 'null';
  }

  if (isFloat && Number.isInteger(value)) {
    return `${String(value)}.0`;
  }

  return JSON.stringify(value);
}

function formatArray({ depth, format, items }: FormatArrayInput): string {
  if (items.length === 0) {
    return '[]';
  }

  const childIndent = ' '.repeat((depth + 1) * INDENT_STEP);
  const closeIndent = ' '.repeat(depth * INDENT_STEP);
  const rendered = items.map((item) => `${childIndent}${format({ depth: depth + 1, isFloat: false, value: item })}`);

  return `[\n${rendered.join(',\n')}\n${closeIndent}]`;
}

function formatObject({ depth, format, record }: FormatObjectInput): string {
  const rawEntries: [string, unknown][] = Object.entries(record);
  const definedEntries = rawEntries.filter(([, entryValue]) => entryValue !== undefined);
  const entries = new Map<string, unknown>(definedEntries);
  const sortedKeys = [...entries.keys()].toSorted();

  if (sortedKeys.length === 0) {
    return '{}';
  }

  const childIndent = ' '.repeat((depth + 1) * INDENT_STEP);
  const closeIndent = ' '.repeat(depth * INDENT_STEP);

  const rendered = sortedKeys.map((key) => {
    const isFloat = FLOAT_KEYS.has(key);
    const entryValue = entries.get(key);
    const formatted = format({ depth: depth + 1, isFloat, value: entryValue });

    return `${childIndent}${JSON.stringify(key)}: ${formatted}`;
  });

  return `{\n${rendered.join(',\n')}\n${closeIndent}}`;
}

function formatValue({ depth, isFloat, value }: FormatValueInput): string {
  if (typeof value === 'number') {
    return formatNumber({ isFloat, value });
  }

  if (Array.isArray(value)) {
    return formatArray({ depth, format: formatValue, items: value });
  }

  if (typeof value === 'object' && value !== null) {
    return formatObject({ depth, format: formatValue, record: value });
  }

  return JSON.stringify(value);
}

/** Renders `report` as one pretty-printed canonical JSON document with sorted keys and a final newline. */
export function renderJson({ report }: RenderJsonInput): string {
  return `${formatValue({ depth: 0, isFloat: false, value: report })}\n`;
}
