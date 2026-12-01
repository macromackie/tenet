/** A small JSON Schema check, for the part of JSON Schema the lead's submit tools use. */

import { Option, Schema } from 'effect';

/** Input of `checkJsonSchema`. `path` names the value in a problem. */
export type CheckValueInput = { readonly path: string; readonly schema: unknown; readonly value: unknown };

type NodeInput = { readonly node: Readonly<Record<string, unknown>>; readonly path: string; readonly value: unknown };

type CheckFieldsInput = NodeInput & { readonly record: Readonly<Record<string, unknown>> };

const JsonObject = Schema.Record(Schema.String, Schema.Unknown);
const JsonArray = Schema.Array(Schema.Unknown);
const Texts = Schema.Array(Schema.String);
const decodeObject = Schema.decodeUnknownOption(JsonObject, { onExcessProperty: 'error' });
const decodeArray = Schema.decodeUnknownOption(JsonArray, { onExcessProperty: 'error' });
const decodeTexts = Schema.decodeUnknownOption(Texts, { onExcessProperty: 'error' });

/** Input of `checkEnum`: one node of the walk. */
type CheckEnumInput = NodeInput;

function checkEnum({ node, path, value }: CheckEnumInput): readonly string[] {
  const allowed = decodeArray(node['enum']);

  if (Option.isNone(allowed) || allowed.value.includes(value)) {
    return [];
  }

  return [`${path} must be one of ${JSON.stringify(allowed.value)}`];
}

/** Input of `checkString`: the fields it reads of `NodeInput`. */
type CheckStringInput = Pick<NodeInput, 'path' | 'value'>;

function checkString({ path, value }: CheckStringInput): readonly string[] {
  if (typeof value === 'string') {
    return [];
  }

  return [`${path} must be a string`];
}

/** Input of `#checkArray`: one node of the walk. */
type CheckArrayInput = NodeInput;

/** Walks a value and its schema together. A schema keyword this check does not know accepts anything. */
class SchemaWalk {
  /** Every problem of one value against one schema. */
  checkValue({ path, schema, value }: CheckValueInput): readonly string[] {
    const node = decodeObject(schema);

    if (Option.isNone(node)) {
      return [];
    }

    const typed = this.#checkType({ node: node.value, path, value });
    const listed = checkEnum({ node: node.value, path, value });

    return [...typed, ...listed];
  }

  #checkArray({ node, path, value }: CheckArrayInput): readonly string[] {
    const items = decodeArray(value);

    if (Option.isNone(items)) {
      return [`${path} must be an array`];
    }

    return [...items.value.entries()].flatMap(([index, item]) => {
      const at = `${path}[${String(index)}]`;

      return this.checkValue({ path: at, schema: node['items'], value: item });
    });
  }

  #checkFields({ node, path, record }: CheckFieldsInput): readonly string[] {
    const declared = decodeObject(node['properties']);
    const properties = Option.getOrElse(declared, (): Readonly<Record<string, unknown>> => ({}));
    const listed = decodeTexts(node['required']);
    const required = Option.getOrElse(listed, (): readonly string[] => []);
    const missing = required.filter((key) => !(key in record)).map((key) => `${path}.${key} is required`);
    const isClosed = node['additionalProperties'] === false;
    const extra = Object.keys(record).filter((key) => isClosed && !(key in properties));

    const nested = Object.entries(record).flatMap(([key, item]) =>
      this.checkValue({ path: `${path}.${key}`, schema: properties[key], value: item }),
    );

    return [...missing, ...extra.map((key) => `${path}.${key} is not allowed`), ...nested];
  }

  #checkObject(input: NodeInput): readonly string[] {
    const record = decodeObject(input.value);
    const asArray = decodeArray(input.value);
    const isArray = Option.isSome(asArray);

    if (Option.isNone(record) || isArray) {
      return [`${input.path} must be an object`];
    }

    return this.#checkFields({ ...input, record: record.value });
  }

  #checkType(input: NodeInput): readonly string[] {
    switch (input.node['type']) {
      case 'array': {
        return this.#checkArray(input);
      }
      case 'object': {
        return this.#checkObject(input);
      }
      case 'string': {
        return checkString(input);
      }
      default: {
        return [];
      }
    }
  }
}

/** Returns every way the value breaks the schema. */
export function checkJsonSchema(input: CheckValueInput): readonly string[] {
  const walk = new SchemaWalk();

  return walk.checkValue(input);
}
