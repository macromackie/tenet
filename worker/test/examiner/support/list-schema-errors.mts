/** A small JSON Schema validator for the fake agent runtime, covering the keywords the examiner's tools use. */

import { Option } from 'effect';

type Fields = ReadonlyMap<string, unknown>;

/** Input of `listSchemaErrors`. `at` names the value in each error, such as `arguments.cases[0]`. */
export type ListSchemaErrorsInput = { readonly at: string; readonly schema: unknown; readonly value: unknown };

type ListSchemaErrors = (input: ListSchemaErrorsInput) => readonly string[];

type ReadFieldsInput = { readonly value: unknown };

type CheckNodeInput = {
  readonly at: string;
  readonly keywords: Fields;
  readonly recurse: ListSchemaErrors;
  readonly value: unknown;
};

type CheckLeastInput = { readonly at: string; readonly least: unknown; readonly size: number; readonly what: string };

type CheckItemInput = { readonly item: unknown; readonly parent: CheckNodeInput; readonly where: string };

/** Every keyword this validator knows. A schema with any other keyword fails, so a test never trusts a keyword it skips. */
const KNOWN_KEYWORDS: ReadonlySet<string> = new Set([
  'additionalProperties',
  'description',
  'enum',
  'items',
  'minItems',
  'minLength',
  'minimum',
  'pattern',
  'properties',
  'required',
  'type',
]);

function readFields({ value }: ReadFieldsInput): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return new Map();
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(value);

  return new Map(entries);
}

/** Input of `readStrings`: one value of the schema walk, as for `readFields`. */
type ReadStringsInput = ReadFieldsInput;

function readStrings({ value }: ReadStringsInput): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const items: readonly unknown[] = value;

  return items.filter((item) => typeof item === 'string');
}

function checkLeast({ at, least, size, what }: CheckLeastInput): readonly string[] {
  if (typeof least === 'number' && size < least) {
    return [`${at} has fewer than ${String(least)} ${what}`];
  }

  return [];
}

type CheckKeysInput = { readonly at: string; readonly fields: Fields; readonly keywords: Fields; readonly properties: Fields };

/** A required key that is missing, and a key the schema does not name when it allows no other. */
function checkKeys({ at, fields, keywords, properties }: CheckKeysInput): readonly string[] {
  const requiredKeys = keywords.get('required');
  const missing = readStrings({ value: requiredKeys }).filter((key) => !fields.has(key));
  const closed = keywords.get('additionalProperties') === false;
  const extra = [...fields.keys()].filter((key) => closed && !properties.has(key));
  const missingErrors = missing.map((key) => `${at}.${key} is required`);
  const extraErrors = extra.map((key) => `${at}.${key} is not allowed`);

  return [...missingErrors, ...extraErrors];
}

/** Input of `checkObject`: one node of the schema walk. */
type CheckObjectInput = CheckNodeInput;

function checkObject({ at, keywords, recurse, value }: CheckObjectInput): readonly string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [`${at} is not an object`];
  }

  const fields = readFields({ value });
  const propertySchemas = keywords.get('properties');
  const properties = readFields({ value: propertySchemas });
  const keyErrors = checkKeys({ at, fields, keywords, properties });

  const nested = [...fields].flatMap(([key, field]) => {
    const schema = properties.get(key);

    return recurse({ at: `${at}.${key}`, schema, value: field });
  });

  return [...keyErrors, ...nested];
}

function checkItem({ item, parent, where }: CheckItemInput): readonly string[] {
  const schema = parent.keywords.get('items');

  return parent.recurse({ at: `${parent.at}[${where}]`, schema, value: item });
}

function checkArray(input: CheckNodeInput): readonly string[] {
  const { at, keywords, value } = input;

  if (!Array.isArray(value)) {
    return [`${at} is not an array`];
  }

  const items: readonly unknown[] = value;
  const least = keywords.get('minItems');
  const count = checkLeast({ at, least, size: items.length, what: 'items' });

  const nested = [...items.entries()].flatMap(([index, item]) => {
    const where = String(index);

    return checkItem({ item, parent: input, where });
  });

  return [...count, ...nested];
}

type CheckShapeInput = { readonly at: string; readonly keywords: Fields; readonly value: string };

/** A string that does not match the pattern, or is not in the list of allowed values. */
function checkShape({ at, keywords, value }: CheckShapeInput): readonly string[] {
  const pattern = keywords.get('pattern');
  const allowed = keywords.get('enum');
  const matched = typeof pattern !== 'string' || new RegExp(pattern, 'v').test(value);
  const listed = !keywords.has('enum') || readStrings({ value: allowed }).includes(value);
  const shape = [matched || `${at} does not match the pattern`, listed || `${at} is not an allowed value`];

  return shape.filter((error) => typeof error === 'string');
}

/** Input of `checkString`: the fields it reads of `CheckNodeInput`. */
type CheckStringInput = Omit<CheckNodeInput, 'recurse'>;

function checkString({ at, keywords, value }: CheckStringInput): readonly string[] {
  if (typeof value !== 'string') {
    return [`${at} is not a string`];
  }

  const least = keywords.get('minLength');
  const length = checkLeast({ at, least, size: value.length, what: 'characters' });
  const shape = checkShape({ at, keywords, value });

  return [...length, ...shape];
}

/** Input of `checkInteger`: the fields it reads of `CheckNodeInput`. */
type CheckIntegerInput = Omit<CheckNodeInput, 'recurse'>;

function checkInteger({ at, keywords, value }: CheckIntegerInput): readonly string[] {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return [`${at} is not an integer`];
  }

  const least = keywords.get('minimum');

  if (typeof least === 'number' && value < least) {
    return [`${at} is less than ${String(least)}`];
  }

  return [];
}

type ListUnknownKeywordsInput = { readonly keywords: Fields };

/** A keyword this validator does not know, as an error, so a test never trusts a keyword it skips. */
function listUnknownKeywords({ keywords }: ListUnknownKeywordsInput): readonly string[] {
  const unknown = [...keywords.keys()].filter((keyword) => !KNOWN_KEYWORDS.has(keyword));

  return unknown.map((keyword) => `the fake runtime does not know the schema keyword ${keyword}`);
}

/** The checks of each JSON type the examiner's tools use. */
const CHECKS: ReadonlyMap<unknown, (input: CheckNodeInput) => readonly string[]> = new Map([
  ['array', checkArray],
  ['integer', checkInteger],
  ['object', checkObject],
  ['string', checkString],
]);

/** Input of `readCheck`: the keywords, as for `listUnknownKeywords`. */
type ReadCheckInput = ListUnknownKeywordsInput;

/** The check of the schema's JSON type, or none for a type the examiner's tools do not use. */
function readCheck({ keywords }: ReadCheckInput): Option.Option<(input: CheckNodeInput) => readonly string[]> {
  const type = keywords.get('type');
  const found = CHECKS.get(type);

  return Option.fromUndefinedOr(found);
}

/**
 * Lists every way `value` breaks `schema`, as the agent runtime would before it calls a tool. A value with no schema,
 * such as a property the schema does not name, is accepted here and reported by its parent's `additionalProperties`.
 */
export function listSchemaErrors({ at, schema, value }: ListSchemaErrorsInput): readonly string[] {
  const keywords = readFields({ value: schema });
  const unknown = listUnknownKeywords({ keywords });
  const check = readCheck({ keywords });
  const checkChild: ListSchemaErrors = (child) => listSchemaErrors(child);

  if (unknown.length > 0) {
    return unknown;
  }

  if (Option.isNone(check)) {
    return [];
  }

  return check.value({ at, keywords, recurse: checkChild, value });
}
