/** Renders a span's location as `path:line:column` or `path:line`. */
import { Option } from 'effect';
import { cleanLine } from '../../clean/index.mts';
import type { Span } from './types.mts';

/** Input of `renderLocation`. */
type RenderLocationInput = { readonly span: Span };

/** Formats `span` as `path:line:column` when a column is present, or `path:line` otherwise. */
export function renderLocation({ span }: RenderLocationInput): string {
  const path = cleanLine({ text: span.path });
  const base = `${path}:${String(span.line)}`;
  const withColumn = Option.map(span.column, (column) => `${base}:${String(column)}`);

  return Option.getOrElse(withColumn, () => base);
}
