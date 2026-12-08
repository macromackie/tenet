/** JSON as Tenet writes its files: keys sorted, a two-space indent and a final newline. */
import { PackExamError } from './types.mts';

const INDENT = 2;

/** A JSON value as a receipt holds it. */
type Json = boolean | number | string | JsonList | { readonly [key: string]: Json };

/** A JSON array. */
type JsonList = readonly Json[];

/** An object or array with every object's keys sorted. `null` ends the tool. */
function sortObject(value: object | null): Json {
  if (value === null) {
    throw new PackExamError({ message: 'a receipt holds no null' });
  }

  if (Array.isArray(value)) {
    // oxlint-disable-next-line no-use-before-define -- Objects and arrays nest, so the two sorts recurse.
    return value.map((item: unknown) => sortKeys(item));
  }

  const pairs = Object.entries(value);
  const fields = new Map(pairs);
  // Code unit order is byte order for these ASCII keys, the order the CLI writes.
  const keys = [...fields.keys()].toSorted();

  const sorted = keys.map((key) => {
    const field: unknown = fields.get(key);

    // oxlint-disable-next-line no-use-before-define -- Objects and arrays nest, so the two sorts recurse.
    return [key, sortKeys(field)] as const;
  });

  // ast-grep-ignore: object-from-entries-typescript -- A rendered JSON object is a plain object.
  return Object.fromEntries(sorted);
}

/** The value as JSON with the keys of every object sorted. A value that is not JSON ends the tool. */
function sortKeys(value: unknown): Json {
  switch (typeof value) {
    case 'boolean':
    case 'number':
    case 'string': {
      return value;
    }
    case 'object': {
      return sortObject(value);
    }
    case 'bigint':
    case 'function':
    case 'symbol':
    case 'undefined': {
      const message = `a receipt holds no ${JSON.stringify(typeof value)}`;

      throw new PackExamError({ message });
    }
  }
}

/** Renders a value the way the CLI renders a receipt, so the same exam writes the same bytes. */
export function renderCanonical(value: unknown): string {
  const sorted = sortKeys(value);
  const text = JSON.stringify(sorted, null, INDENT);

  return `${text}\n`;
}
