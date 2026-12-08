/** Decoding an unknown value into a plain string-keyed record. */
import { Option, Schema } from 'effect';

/** A plain JSON/TOML/YAML object with string keys. */
export type PlainRecord = Readonly<Record<string, unknown>>;

/** Input of `decodeRecord`. */
type DecodeRecordInput = Readonly<{ value: unknown }>;

const PlainObject = Schema.Record(Schema.String, Schema.Unknown);
const decodePlainObject = Schema.decodeUnknownOption(PlainObject, { onExcessProperty: 'error' });

/** Decodes `value` into a plain record, returning `Option.none()` for primitives, null, or arrays. */
export function decodeRecord({ value }: DecodeRecordInput): Option.Option<PlainRecord> {
  if (Array.isArray(value)) {
    return Option.none();
  }

  return decodePlainObject(value);
}
