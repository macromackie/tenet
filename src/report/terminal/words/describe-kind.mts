/** Describes a contract `Kind` in plain words. */
import type { Kind } from '../../model/index.mts';

const KIND_LABELS = {
  boundary: 'boundary',
  function: 'function',
  machine: 'machine',
  package: 'package',
} as const satisfies Readonly<Record<Kind, string>>;

/** Input of `describeKind`. */
type DescribeKindInput = { readonly kind: Kind };

/** Returns the plain-English name of a contract `Kind`. */
export function describeKind({ kind }: DescribeKindInput): string {
  return KIND_LABELS[kind];
}
