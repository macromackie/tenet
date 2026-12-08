/** Draws the error card for a failure of Tenet itself, including any located document snippet. */
import { Option } from 'effect';
import { cleanLine } from '../../clean/index.mts';
import type { DocumentProblem, Failure } from '../../model/index.mts';
import { drawSpan, renderLocation, renderRow, type Draw, type Span } from '../format/index.mts';
import { markTone } from '../paint/index.mts';

type BuildProblemSpanInput = { readonly problem: DocumentProblem };
type RenderDocumentLinesInput = { readonly draw: Draw; readonly problem: DocumentProblem };
type RenderHelpRowsInput = { readonly draw: Draw; readonly failure: Failure };

/** Input of `drawFailure`. */
type DrawFailureInput = { readonly draw: Draw; readonly failure: Failure };

function buildProblemSpan({ problem }: BuildProblemSpanInput): Span {
  return {
    column: Option.fromNullishOr(problem.column),
    endColumn: Option.none(),
    endLine: Option.none(),
    label: Option.fromNullishOr(problem.label),
    line: problem.line,
    path: problem.path,
  };
}

function renderDocumentLines({ draw, problem }: RenderDocumentLinesInput): readonly string[] {
  const span = buildProblemSpan({ problem });
  const drawn = drawSpan({ draw, span, tone: 'violated' });

  return Option.getOrElse(drawn, () => {
    const location = renderLocation({ span });

    return [renderRow({ draw, name: 'at', value: location })];
  });
}

function renderHelpRows({ draw, failure }: RenderHelpRowsInput): readonly string[] {
  const raw = Option.fromNullishOr(failure.help);
  const cleaned = Option.map(raw, (text) => cleanLine({ text }));
  const nonEmpty = Option.filter(cleaned, (text) => text.length > 0);
  const row = Option.map(nonEmpty, (help) => renderRow({ draw, name: 'help', value: help }));

  return Option.toArray(row);
}

/** Renders the card of Tenet's own failure: message, optional file snippet, error code, and help. */
export function drawFailure({ draw, failure }: DrawFailureInput): readonly string[] {
  const badge = markTone({ paint: draw.paint, text: 'error', tone: 'violated' });
  const header = `${badge}  ${cleanLine({ text: failure.message })}`;
  const documentOption = Option.fromNullishOr(failure.document);
  const mappedDocument = Option.map(documentOption, (problem) => renderDocumentLines({ draw, problem }));
  const documentLines = Option.getOrElse(mappedDocument, () => []);
  const cleanCode = cleanLine({ text: failure.code });
  const codeRow = renderRow({ draw, name: 'code', value: cleanCode });
  const helpRows = renderHelpRows({ draw, failure });

  return [header, ...documentLines, codeRow, ...helpRows];
}
