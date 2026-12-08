/** Shared drawing context and source-span types for terminal rendering. */
import type { Option } from 'effect';
import type { SourceLines } from '../../model/index.mts';
import type { Paint } from '../paint/index.mts';

/** Shared context passed to every terminal drawing function. */
export type Draw = {
  readonly paint: Paint;
  readonly sources: SourceLines;
  readonly width: number;
};

/** A located source span to draw. Lines and columns are 1-based, and `endColumn` is just past the span. */
export type Span = {
  readonly column: Option.Option<number>;
  readonly endColumn: Option.Option<number>;
  readonly endLine: Option.Option<number>;
  readonly label: Option.Option<string>;
  readonly line: number;
  readonly path: string;
};

/** One source line of a span, cleaned, together with its display column map. */
export type Shown = {
  readonly columns: readonly number[];
  readonly number: number;
  readonly text: string;
};
