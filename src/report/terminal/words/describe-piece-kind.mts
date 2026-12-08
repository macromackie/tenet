/** Describes a map row's `PieceKind` in plain words. */
import type { PieceKind } from '../../model/index.mts';

const PIECE_KIND_LABELS = {
  boundary: 'boundary',
  exempt: 'exempt',
  function: 'function',
  machine: 'machine',
  mixed: 'mixed',
  package: 'package',
} as const satisfies Readonly<Record<PieceKind, string>>;

/** Input of `describePieceKind`. */
type DescribePieceKindInput = { readonly kind: PieceKind };

/** Returns the plain-English name of a `PieceKind`. */
export function describePieceKind({ kind }: DescribePieceKindInput): string {
  return PIECE_KIND_LABELS[kind];
}
