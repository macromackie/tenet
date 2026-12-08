/** Checks whether an unknown JSON value matches a JSON Schema `type` keyword. */

type ValueInput = { readonly value: unknown };
type IsNamedKindInput = { readonly name: string; readonly value: unknown };
type ValueChecker = (input: ValueInput) => boolean;

/** Input of `isJsonKind`. */
type IsJsonKindInput = { readonly kind: unknown; readonly value: unknown };

function isArrayValue({ value }: ValueInput): boolean {
  return Array.isArray(value);
}

function isBooleanValue({ value }: ValueInput): boolean {
  return typeof value === 'boolean';
}

function isIntegerValue({ value }: ValueInput): boolean {
  return typeof value === 'number' && Number.isInteger(value);
}

function isNullValue({ value }: ValueInput): boolean {
  return value === null;
}

function isNumberValue({ value }: ValueInput): boolean {
  return typeof value === 'number';
}

function isObjectValue({ value }: ValueInput): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringValue({ value }: ValueInput): boolean {
  return typeof value === 'string';
}

const KIND_CHECKERS: ReadonlyMap<string, ValueChecker> = new Map<string, ValueChecker>([
  ['array', isArrayValue],
  ['boolean', isBooleanValue],
  ['integer', isIntegerValue],
  ['null', isNullValue],
  ['number', isNumberValue],
  ['object', isObjectValue],
  ['string', isStringValue],
]);

function isNamedKind({ name, value }: IsNamedKindInput): boolean {
  const checker = KIND_CHECKERS.get(name);

  if (checker === undefined) {
    return false;
  }

  return checker({ value });
}

/** Reports whether `value` matches the JSON Schema `type` value `kind` (string or union array). */
export function isJsonKind({ kind, value }: IsJsonKindInput): boolean {
  if (Array.isArray(kind)) {
    return kind.some((one) => isJsonKind({ kind: one, value }));
  }

  return typeof kind === 'string' && isNamedKind({ name: kind, value });
}
