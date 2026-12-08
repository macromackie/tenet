/** Draws the terminal card for a single clause: header, snippets, evidence, source, finder, and verified fix. */
import { Option } from 'effect';
import { cleanLine, cleanSource, splitLines } from '../clean/index.mts';
import type { ClauseReport, ContractReport, FindingReport } from '../model/index.mts';
import { drawSpan, renderHeader, renderLocation, renderRow, renderRows, type Draw, type Span } from './format/index.mts';
import { markTone } from './paint/index.mts';
import {
  describeDecidedBy,
  describeReason,
  describeSource,
  describeState,
  fillToWidth,
  pickStateTone,
  quoteArgument,
} from './words/index.mts';

const FIX_SUMMARY_WIDTH = 30;
const OUTPUT_LINES_LIMIT = 20;

type BuildFindingSpanInput = { readonly finding: FindingReport };
type DescribeFoundByInput = { readonly clause: ClauseReport; readonly how: string };
type RenderAtRowInput = { readonly draw: Draw; readonly finding: FindingReport };
type RenderOutputRowsInput = { readonly draw: Draw; readonly output: Option.Option<string> };
type RenderEvidenceRowsInput = { readonly draw: Draw; readonly finding: FindingReport };

type RenderFixRowsInput = {
  readonly contract: ContractReport;
  readonly draw: Draw;
  readonly finding: FindingReport;
};

type DrawFindingInput = {
  readonly clause: ClauseReport;
  readonly contract: ContractReport;
  readonly draw: Draw;
  readonly finding: FindingReport;
  readonly isFirst: boolean;
};

/** Input of `drawClause`. */
type DrawClauseInput = {
  readonly clause: ClauseReport;
  readonly contract: ContractReport;
  readonly draw: Draw;
};

function buildFindingSpan({ finding }: BuildFindingSpanInput): Span {
  return {
    column: Option.fromNullishOr(finding.column),
    endColumn: Option.fromNullishOr(finding.end_column),
    endLine: Option.fromNullishOr(finding.end_line),
    label: Option.some(finding.label),
    line: finding.line,
    path: finding.path,
  };
}

function describeFoundBy({ clause, how }: DescribeFoundByInput): string {
  if (clause.cached) {
    return `${how}, reused from the verdict cache`;
  }

  return how;
}

type CleanOptionalFieldInput = { readonly finding: FindingReport; readonly key: 'expected' | 'observed' };

function cleanOptionalField({ finding, key }: CleanOptionalFieldInput): Option.Option<string> {
  const present = Option.fromNullishOr(finding[key]);
  const cleaned = Option.map(present, (value) => cleanLine({ text: value }));

  return Option.filter(cleaned, (value) => value.length > 0);
}

function renderAtRow({ draw, finding }: RenderAtRowInput): string {
  const span = buildFindingSpan({ finding });
  const location = renderLocation({ span });
  const label = cleanLine({ text: finding.label });

  if (label.length === 0) {
    return renderRow({ draw, name: 'at', value: location });
  }

  return renderRow({ draw, name: 'at', value: `${location}   ${label}` });
}

function renderOutputRows({ draw, output }: RenderOutputRowsInput): readonly string[] {
  const rawText = Option.getOrElse(output, () => '');
  const rawLines = splitLines({ text: rawText });
  const kept = rawLines.map((line) => cleanSource({ text: line }).text).filter((line) => line.length > 0);
  const start = Math.max(0, kept.length - OUTPUT_LINES_LIMIT);
  const tail = kept.slice(start);

  return renderRows({ draw, name: 'output', values: tail });
}

function renderEvidenceRows({ draw, finding }: RenderEvidenceRowsInput): readonly string[] {
  const observed = cleanOptionalField({ finding, key: 'observed' });
  const expected = cleanOptionalField({ finding, key: 'expected' });

  if (Option.isSome(observed) && Option.isSome(expected)) {
    return [renderRow({ draw, name: 'observed', value: `${observed.value}, expected ${expected.value}` })];
  }

  if (Option.isSome(observed)) {
    return [renderRow({ draw, name: 'observed', value: observed.value })];
  }

  if (Option.isSome(expected)) {
    return [renderRow({ draw, name: 'expected', value: expected.value })];
  }

  const output = Option.fromNullishOr(finding.output);

  return renderOutputRows({ draw, output });
}

function renderFixRows({ contract, draw, finding }: RenderFixRowsInput): readonly string[] {
  const maybeFix = Option.fromNullishOr(finding.fix);

  const mapped = Option.map(maybeFix, (fix) => {
    const command = `tenet fix ${quoteArgument({ value: contract.name })}`;
    const cleanSummary = cleanLine({ text: fix.summary });
    const summary = fillToWidth({ text: cleanSummary, width: FIX_SUMMARY_WIDTH });
    const boldCommand = markTone({ paint: draw.paint, text: command, tone: 'bold' });

    return renderRow({ draw, name: 'fix', value: `${summary}   ${boldCommand}` });
  });

  return Option.toArray(mapped);
}

type RenderSourceRowsInput = { readonly clause: ClauseReport; readonly draw: Draw; readonly isFirst: boolean };

function renderSourceRows({ clause, draw, isFirst }: RenderSourceRowsInput): readonly string[] {
  if (!isFirst) {
    return [];
  }

  const sourceText = describeSource({ source: clause.source });

  return [renderRow({ draw, name: 'source', value: sourceText })];
}

function drawFinding({ clause, contract, draw, finding, isFirst }: DrawFindingInput): readonly string[] {
  const span = buildFindingSpan({ finding });
  const drawnSpan = drawSpan({ draw, span, tone: 'violated' });
  const snippet = Option.getOrElse(drawnSpan, () => [renderAtRow({ draw, finding })]);
  const evidence = renderEvidenceRows({ draw, finding });
  const cleanFinder = cleanLine({ text: finding.found_by });
  const foundBy = describeFoundBy({ clause, how: cleanFinder });
  const foundRow = renderRow({ draw, name: 'found by', value: foundBy });

  return [...snippet, ...evidence, ...renderSourceRows({ clause, draw, isFirst }), foundRow, ...renderFixRows({ contract, draw, finding })];
}

function drawViolatedBody({ clause, contract, draw }: DrawClauseInput): readonly string[] {
  if (clause.findings.length > 0) {
    const lines: string[] = [];

    for (const [index, finding] of clause.findings.entries()) {
      const findingLines = drawFinding({ clause, contract, draw, finding, isFirst: index === 0 });

      lines.push(...findingLines);
    }

    return lines;
  }

  const sourceText = describeSource({ source: clause.source });
  const decided = describeDecidedBy({ by: clause.by });
  const decidedText = describeFoundBy({ clause, how: decided });

  return [
    renderRow({ draw, name: 'source', value: sourceText }),
    renderRow({ draw, name: 'found by', value: decidedText }),
  ];
}

function drawUnverifiedBody({ clause, draw }: DrawClauseInput): readonly string[] {
  const reasonOption = Option.fromNullishOr(clause.reason);
  const described = Option.map(reasonOption, (reason) => describeReason({ reason }));
  const why = Option.getOrElse(described, () => 'the clause could not be decided');
  const findingRows = clause.findings.map((finding) => renderAtRow({ draw, finding }));

  return [renderRow({ draw, name: 'why', value: why }), ...findingRows];
}

/** Draws the terminal card for one `ClauseReport` inside its `ContractReport`. */
export function drawClause({ clause, contract, draw }: DrawClauseInput): readonly string[] {
  const tone = pickStateTone({ state: clause.state });
  const word = describeState({ state: clause.state });
  const header = renderHeader({ draw, name: contract.name, text: clause.sentence, tone, word });

  switch (clause.state) {
    case 'violated': {
      return [header, ...drawViolatedBody({ clause, contract, draw })];
    }
    case 'unverified': {
      return [header, ...drawUnverifiedBody({ clause, contract, draw })];
    }
    case 'holds': {
      const sourceText = describeSource({ source: clause.source });
      const decided = describeDecidedBy({ by: clause.by });
      const checked = describeFoundBy({ clause, how: `by ${decided}` });

      return [header, renderRow({ draw, name: 'source', value: sourceText }), renderRow({ draw, name: 'checked', value: checked })];
    }
  }
}
