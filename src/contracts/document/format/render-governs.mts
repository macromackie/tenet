/** Rendering the `governs` frontmatter key and value. */
import { Option } from 'effect';
import type { LineEnding } from '../types.mts';
import { renderYamlScalar } from './render-yaml-scalar.mts';

/** Input of `renderGoverns`. */
type RenderGovernsInput = Readonly<{
  globs: readonly string[];
  indent: Option.Option<string>;
  newline: LineEnding;
}>;

/** Renders the `governs` frontmatter entry, keeping a list indent when provided. */
export function renderGoverns({ globs, indent, newline }: RenderGovernsInput): string {
  const single = globs[0];

  if (globs.length === 1 && single !== undefined && Option.isNone(indent)) {
    const scalar = renderYamlScalar({ value: single });

    return `governs: ${scalar}${newline}`;
  }

  const prefix = Option.getOrElse(indent, () => '  - ');

  const items = globs.map((glob) => {
    const scalar = renderYamlScalar({ value: glob });

    return `${prefix}${scalar}${newline}`;
  });

  return `governs:${newline}${items.join('')}`;
}
