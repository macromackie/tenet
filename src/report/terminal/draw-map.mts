/** Draws the project map: header line, first-run introduction when empty, and piece progress bars. */
import { Option } from 'effect';
import { cleanLine, countChars } from '../clean/index.mts';
import type { Piece, Report } from '../model/index.mts';
import type { Draw } from './format/index.mts';
import { markTone, type Tone } from './paint/index.mts';
import { countItems, describePieceKind, fillToWidth, formatPercent } from './words/index.mts';

const TWICE = 2;
const BAR_CELLS = 10;
const TRAILING_WHITESPACE_PATTERN = /\p{White_Space}+$/v;

const FIRST_RUN_LINES = [
  '  Tenet sorts this code into pieces, drafts a contract for each,',
  '  and examines a keeper on planted bugs before trusting its verdicts.',
] as const;

type PieceStatus = { readonly text: string; readonly tone: Tone };
type CountFilledCellsInput = { readonly piece: Piece };
type DrawBarInput = { readonly draw: Draw; readonly piece: Piece };
type DescribeStatusInput = { readonly piece: Piece };
type DrawHeaderInput = { readonly draw: Draw; readonly report: Report };

type DrawRowInput = {
  readonly draw: Draw;
  readonly kindWidth: number;
  readonly path: string;
  readonly pathWidth: number;
  readonly piece: Piece;
};

type DrawRowsInput = { readonly draw: Draw; readonly pieces: readonly Piece[] };

/** Input of `drawMap`. */
type DrawMapInput = { readonly draw: Draw; readonly report: Report };

function countFilledCells({ piece }: CountFilledCellsInput): number {
  const total = piece.holds + piece.violated + piece.unverified;

  if (piece.holds === 0) {
    return 0;
  }

  if (piece.holds >= total) {
    return BAR_CELLS;
  }

  const rounded = Math.floor((piece.holds * BAR_CELLS * TWICE + total) / (total * TWICE));
  const boundedLow = Math.max(1, rounded);

  return Math.min(BAR_CELLS - 1, boundedLow);
}

function drawBar({ draw, piece }: DrawBarInput): string {
  if (piece.kind === 'exempt') {
    return fillToWidth({ text: '', width: BAR_CELLS });
  }

  const full = countFilledCells({ piece });
  const heldCells = draw.paint.fullCell.repeat(full);
  const openCells = draw.paint.emptyCell.repeat(BAR_CELLS - full);
  const held = markTone({ paint: draw.paint, text: heldCells, tone: 'holds' });
  const open = markTone({ paint: draw.paint, text: openCells, tone: 'dim' });

  return `${held}${open}`;
}

function describeExemptStatus({ piece }: DescribeStatusInput): PieceStatus {
  const raw = Option.fromNullishOr(piece.reason);
  const cleaned = Option.map(raw, (text) => cleanLine({ text }));

  return { text: Option.getOrElse(cleaned, () => ''), tone: 'dim' };
}

function describeActiveStatus({ piece }: DescribeStatusInput): PieceStatus {
  if (piece.unverified > 0) {
    return { text: `${String(piece.unverified)} unverified`, tone: 'unverified' };
  }

  if (piece.holds > 0) {
    return { text: 'all hold', tone: 'holds' };
  }

  return { text: 'no clauses yet', tone: 'dim' };
}

function describeStatus({ piece }: DescribeStatusInput): PieceStatus {
  if (piece.kind === 'exempt') {
    return describeExemptStatus({ piece });
  }

  if (piece.violated > 0) {
    return { text: `${String(piece.violated)} violated`, tone: 'violated' };
  }

  if (piece.split.length > 0) {
    return { text: 'split proposed', tone: 'unverified' };
  }

  return describeActiveStatus({ piece });
}

type FormatSharePartsInput = { readonly report: Report };

function formatShareParts({ report }: FormatSharePartsInput): readonly string[] {
  const catchRate = Option.fromNullishOr(report.summary.catch_rate);
  const catchText = Option.map(catchRate, (rate) => `catches ${formatPercent({ share: rate })} of planted bugs`);
  const scriptShare = Option.fromNullishOr(report.summary.script_share);
  const scriptText = Option.map(scriptShare, (share) => `${formatPercent({ share })} settled by script`);

  return [...Option.toArray(catchText), ...Option.toArray(scriptText)];
}

function drawHeader({ draw, report }: DrawHeaderInput): string {
  const cleanName = cleanLine({ text: report.project.name });
  const name = markTone({ paint: draw.paint, text: cleanName, tone: 'bold' });
  const { contracts } = report.project;

  if (contracts === 0) {
    return `${name}   no contracts yet`;
  }

  const countText = countItems({ many: 'contracts', number: contracts, one: 'contract' });

  return [name, countText, ...formatShareParts({ report })].join('   ');
}

function drawRow({ draw, kindWidth, path, pathWidth, piece }: DrawRowInput): string {
  const status = describeStatus({ piece });
  const kindLabel = describePieceKind({ kind: piece.kind });
  const kind = fillToWidth({ text: kindLabel, width: kindWidth });
  const paddedPath = fillToWidth({ text: path, width: pathWidth });
  const badge = markTone({ paint: draw.paint, text: status.text, tone: status.tone });

  return `  ${paddedPath}   ${kind}   ${drawBar({ draw, piece })}   ${badge}`.replace(TRAILING_WHITESPACE_PATTERN, '');
}

function drawRows({ draw, pieces }: DrawRowsInput): readonly string[] {
  const paths = pieces.map((piece) => cleanLine({ text: piece.path }));
  const pathLengths = paths.map((path) => countChars({ text: path }));
  const pathWidth = Math.max(0, ...pathLengths);
  const kindLengths = pieces.map((piece) => describePieceKind({ kind: piece.kind }).length);
  const kindWidth = Math.max(0, ...kindLengths);
  const rows: string[] = [];

  for (const [index, piece] of pieces.entries()) {
    const row = drawRow({ draw, kindWidth, path: paths[index] ?? '', pathWidth, piece });

    rows.push(row);
  }

  return rows;
}

/** Draws the map blocks: header, optional first-run guide, and piece status rows. */
export function drawMap({ draw, report }: DrawMapInput): readonly (readonly string[])[] {
  const blocks: (readonly string[])[] = [[drawHeader({ draw, report })]];

  if (report.project.contracts === 0 && report.pieces.length === 0) {
    blocks.push(FIRST_RUN_LINES);
  }

  const rows = drawRows({ draw, pieces: report.pieces });

  blocks.push(rows);

  return blocks;
}
