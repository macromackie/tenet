/** Rendering one drafted clause in canonical Markdown form. */
import { Option } from 'effect';
import type { DraftClause } from '../../vocabulary/index.mts';
import { renderSourceLine } from '../render-source-line.mts';
import type { LineEnding } from '../types.mts';

/** Input of `renderClause`. */
type RenderClauseInput = Readonly<{ clause: DraftClause; newline: LineEnding }>;

type FormatProseInput = Readonly<{ newline: LineEnding; prose: Option.Option<string> }>;

function formatProseBlock({ newline, prose }: FormatProseInput): string {
  if (Option.isNone(prose)) {
    return '';
  }

  const trimmed = prose.value.trim();

  if (trimmed.length === 0) {
    return '';
  }

  return `${newline}${trimmed}${newline}`;
}

/** Renders one clause heading, optional source line, and optional prose with `newline`. */
export function renderClause({ clause, newline }: RenderClauseInput): string {
  const renderedSource = renderSourceLine({ source: clause.source });
  const formattedSource = Option.map(renderedSource, (line) => `${newline}${line}${newline}`);
  const sourceBlock = Option.getOrElse(formattedSource, () => '');
  const proseOption = Option.fromUndefinedOr(clause.prose);
  const proseBlock = formatProseBlock({ newline, prose: proseOption });

  return `## ${clause.sentence}${newline}${sourceBlock}${proseBlock}`;
}
