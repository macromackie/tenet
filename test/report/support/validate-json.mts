/** Validates a JSON value against the keywords used by `schemas/report.schema.json`. */
import { Option } from 'effect';
import { isJsonKind } from './check-json-kind.mts';

const DEFS_PREFIX = '#/$defs/';

type EntryMap = ReadonlyMap<string, unknown>;
type ValueInput = { readonly value: unknown };
type StripDefsPrefixInput = { readonly reference: string };
type ReportUnknownKeyInput = { readonly at: string; readonly denyAdditional: boolean; readonly key: string };

type ValidateAgainstInput = {
  readonly at: string;
  readonly root: EntryMap;
  readonly schema: unknown;
  readonly value: unknown;
};

type ValidateAgainst = (input: ValidateAgainstInput) => readonly string[];

type ValidateChoicesInput = {
  readonly at: string;
  readonly root: EntryMap;
  readonly rules: EntryMap;
  readonly validate: ValidateAgainst;
  readonly value: unknown;
};

type ValidateValueInput = { readonly at: string; readonly rules: EntryMap; readonly value: unknown };
type ValidateRequiredKeysInput = { readonly at: string; readonly object: EntryMap; readonly rules: EntryMap };

type ValidateObjectInput = {
  readonly at: string;
  readonly object: EntryMap;
  readonly root: EntryMap;
  readonly rules: EntryMap;
  readonly validate: ValidateAgainst;
};

type ValidateArrayInput = {
  readonly at: string;
  readonly root: EntryMap;
  readonly rules: EntryMap;
  readonly validate: ValidateAgainst;
  readonly value: unknown;
};

type ValidateRuleObjectInput = {
  readonly at: string;
  readonly root: EntryMap;
  readonly rules: EntryMap;
  readonly validate: ValidateAgainst;
  readonly value: unknown;
};

type ResolveDefInput = { readonly reference: string; readonly root: EntryMap };

/** Input of `validateJsonSchema`. */
type ValidateJsonSchemaInput = {
  readonly at?: string;
  readonly schema: unknown;
  readonly value: unknown;
};

function buildEntryMap({ value }: ValueInput): Option.Option<EntryMap> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return Option.none();
  }

  const rawEntries: [string, unknown][] = Object.entries(value);
  const entries = new Map<string, unknown>(rawEntries);

  return Option.some(entries);
}

function stripDefsPrefix({ reference }: StripDefsPrefixInput): string {
  if (reference.startsWith(DEFS_PREFIX)) {
    return reference.slice(DEFS_PREFIX.length);
  }

  return reference;
}

function resolveDef({ reference, root }: ResolveDefInput): Option.Option<unknown> {
  const name = stripDefsPrefix({ reference });
  const rawDefs = root.get('$defs');
  const defs = buildEntryMap({ value: rawDefs });

  return Option.flatMap(defs, (map) => {
    const target = map.get(name);

    return Option.fromNullishOr(target);
  });
}

function validateConst({ at, rules, value }: ValidateValueInput): readonly string[] {
  if (!rules.has('const')) {
    return [];
  }

  const constant = rules.get('const');

  if (Object.is(constant, value)) {
    return [];
  }

  return [`${at}: ${JSON.stringify(value)} is not ${JSON.stringify(constant)}`];
}

function validateEnum({ at, rules, value }: ValidateValueInput): readonly string[] {
  const allowed = rules.get('enum');

  if (!Array.isArray(allowed) || allowed.some((item) => Object.is(item, value))) {
    return [];
  }

  return [`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(allowed)}`];
}

function validateValue({ at, rules, value }: ValidateValueInput): readonly string[] {
  const problems: string[] = [...validateConst({ at, rules, value }), ...validateEnum({ at, rules, value })];
  const kind = rules.get('type');

  if (kind !== undefined && !isJsonKind({ kind, value })) {
    const shownValue = JSON.stringify(value);
    const shownKind = JSON.stringify(kind);

    problems.push(`${at}: ${shownValue} is not ${shownKind}`);
  }

  return problems;
}

function validateChoices({ at, root, rules, validate, value }: ValidateChoicesInput): readonly string[] {
  const rawChoices = rules.get('oneOf') ?? rules.get('anyOf');

  if (!Array.isArray(rawChoices)) {
    return [];
  }

  const fits = rawChoices.filter((choice) => validate({ at, root, schema: choice, value }).length === 0).length;

  if (fits === 0 || (rules.has('oneOf') && fits > 1)) {
    return [`${at}: ${String(fits)} choices fit`];
  }

  return [];
}

function validateRequiredKeys({ at, object, rules }: ValidateRequiredKeysInput): readonly string[] {
  const required = rules.get('required');

  if (!Array.isArray(required)) {
    return [];
  }

  const problems: string[] = [];

  for (const key of required) {
    if (typeof key === 'string' && !object.has(key)) {
      const shownKey = JSON.stringify(key);

      problems.push(`${at}: lacks ${shownKey}`);
    }
  }

  return problems;
}

function reportUnknownKey({ at, denyAdditional, key }: ReportUnknownKeyInput): readonly string[] {
  if (denyAdditional) {
    return [`${at}: unknown key ${key}`];
  }

  return [];
}

function validateObject({ at, object, root, rules, validate }: ValidateObjectInput): readonly string[] {
  const rawProperties = rules.get('properties');
  const properties = buildEntryMap({ value: rawProperties });
  const problems = [...validateRequiredKeys({ at, object, rules })];
  const denyAdditional = rules.get('additionalProperties') === false;

  for (const [key, item] of object.entries()) {
    const rule = Option.flatMap(properties, (map) => {
      const candidate = map.get(key);

      return Option.fromNullishOr(candidate);
    });

    const mapped = Option.map(rule, (propertyRule) => validate({ at: `${at}.${key}`, root, schema: propertyRule, value: item }));
    const keyProblems = Option.getOrElse(mapped, () => reportUnknownKey({ at, denyAdditional, key }));

    problems.push(...keyProblems);
  }

  return problems;
}

function validateArray({ at, root, rules, validate, value }: ValidateArrayInput): readonly string[] {
  const itemsRule = rules.get('items');

  if (itemsRule === undefined || !Array.isArray(value)) {
    return [];
  }

  const problems: string[] = [];

  for (const [index, item] of value.entries()) {
    const itemAt = `${at}[${String(index)}]`;
    const itemProblems = validate({ at: itemAt, root, schema: itemsRule, value: item });

    problems.push(...itemProblems);
  }

  return problems;
}

function validateRuleObject({ at, root, rules, validate, value }: ValidateRuleObjectInput): readonly string[] {
  const objectOption = buildEntryMap({ value });
  const mapped = Option.map(objectOption, (object) => validateObject({ at, object, root, rules, validate }));
  const objectProblems = Option.getOrElse(mapped, () => []);

  return [
    ...validateChoices({ at, root, rules, validate, value }),
    ...validateValue({ at, rules, value }),
    ...objectProblems,
    ...validateArray({ at, root, rules, validate, value }),
  ];
}

function validateAgainst({ at, root, schema, value }: ValidateAgainstInput): readonly string[] {
  const maybeRules = buildEntryMap({ value: schema });

  if (Option.isNone(maybeRules)) {
    return [];
  }

  const rules = maybeRules.value;
  const reference = rules.get('$ref');

  if (typeof reference === 'string') {
    const target = resolveDef({ reference, root });
    const mapped = Option.map(target, (resolved) => validateAgainst({ at, root, schema: resolved, value }));

    return Option.getOrElse(mapped, () => []);
  }

  return validateRuleObject({ at, root, rules, validate: validateAgainst, value });
}

/** Returns every validation problem of `value` against `schema` (for the JSON Schema keywords of `report.schema.json`). */
export function validateJsonSchema({ at = '$', schema, value }: ValidateJsonSchemaInput): readonly string[] {
  const root = buildEntryMap({ value: schema });

  if (Option.isNone(root)) {
    return [];
  }

  return validateAgainst({ at, root: root.value, schema, value });
}
