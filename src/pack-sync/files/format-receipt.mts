/** Canonical JSON formatting of a contract receipt: sorted keys, 2-space indent, trailing newline. */
import type { Receipt } from '../../protocol/index.mts';

const JSON_INDENT = 2;

type JsonScalar = boolean | number | string;
type JsonList = readonly JsonValue[];
type JsonObject = { readonly [key: string]: JsonValue };
type JsonValue = JsonList | JsonObject | JsonScalar;

/** Input of `formatReceipt`. */
type FormatReceiptInput = { readonly receipt: Receipt };

type SortValueInput = { readonly value: unknown };
type SortObjectInput = { readonly target: object };
type SortCompositeInput = { readonly value: object };

/** Convert an object's defined entries into a sorted-key plain JSON object. */
function sortObject({ target }: SortObjectInput): JsonValue {
  const entries = Object.entries(target).filter(([, field]) => field !== undefined);
  const fields = new Map(entries);
  const keys = [...fields.keys()].toSorted();

  const sortedPairs = keys.map((key) => {
    const value: unknown = fields.get(key);

    // oxlint-disable-next-line no-use-before-define -- Objects and arrays recurse symmetrically.
    const sorted = sortValue({ value });

    return [key, sorted] as const;
  });

  // ast-grep-ignore: object-from-entries-typescript -- Canonical JSON builds a plain object with sorted keys.
  return Object.fromEntries(sortedPairs);
}

/** Sort a non-null object or array value. */
function sortComposite({ value }: SortCompositeInput): JsonValue {
  if (Array.isArray(value)) {
    // oxlint-disable-next-line no-use-before-define -- Arrays and objects recurse symmetrically.
    return value.map((item: unknown) => sortValue({ value: item }));
  }

  return sortObject({ target: value });
}

/** Recursively sort object keys in a JSON value. */
function sortValue({ value }: SortValueInput): JsonValue {
  switch (typeof value) {
    case 'boolean':
    case 'number':
    case 'string': {
      return value;
    }
    case 'object': {
      if (value === null) {
        return '';
      }

      return sortComposite({ value });
    }
    case 'bigint':
    case 'function':
    case 'symbol':
    case 'undefined': {
      return '';
    }
  }
}

/** Format a receipt as canonical JSON with sorted keys, 2-space indent, and trailing newline. */
export function formatReceipt({ receipt }: FormatReceiptInput): string {
  const sorted = sortValue({ value: receipt });
  const text = JSON.stringify(sorted, undefined, JSON_INDENT);

  return `${text}\n`;
}
