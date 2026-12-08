/** Draws the proposed split blocks for any mixed pieces in a scan report. */
import { Option } from 'effect';
import { cleanLine } from '../clean/index.mts';
import type { Piece } from '../model/index.mts';
import { cleanAlignedPaths, type Draw } from './format/index.mts';
import { markTone } from './paint/index.mts';
import { describeKind, fillToWidth } from './words/index.mts';

type DrawSplitBlockInput = { readonly draw: Draw; readonly piece: Piece };
type DrawReasonLinesInput = { readonly piece: Piece };
type DrawPartLinesInput = { readonly piece: Piece };

/** Input of `drawSplits`. */
type DrawSplitsInput = { readonly draw: Draw; readonly pieces: readonly Piece[] };

function drawReasonLines({ piece }: DrawReasonLinesInput): readonly string[] {
  const raw = Option.fromNullishOr(piece.reason);
  const cleaned = Option.map(raw, (text) => cleanLine({ text }));
  const nonEmpty = Option.filter(cleaned, (text) => text.length > 0);
  const indented = Option.map(nonEmpty, (text) => `  ${text}`);

  return Option.toArray(indented);
}

function drawPartLines({ piece }: DrawPartLinesInput): readonly string[] {
  const rawPaths = piece.split.map((part) => part.path);
  const aligned = cleanAlignedPaths({ paths: rawPaths });
  const lines: string[] = [];

  for (const [index, part] of piece.split.entries()) {
    const padded = fillToWidth({ text: aligned.paths[index] ?? '', width: aligned.width });
    const kind = describeKind({ kind: part.kind });

    lines.push(`    ${padded}   ${kind}`);
  }

  return lines;
}

function drawSplitBlock({ draw, piece }: DrawSplitBlockInput): readonly string[] {
  const title = markTone({ paint: draw.paint, text: 'split proposed', tone: 'unverified' });
  const cleanPath = cleanLine({ text: piece.path });
  const piecePath = markTone({ paint: draw.paint, text: cleanPath, tone: 'bold' });

  return [`${title}  ${piecePath}`, ...drawReasonLines({ piece }), ...drawPartLines({ piece })];
}

/** Renders one split proposal block for each piece that carries proposed split parts. */
export function drawSplits({ draw, pieces }: DrawSplitsInput): readonly (readonly string[])[] {
  return pieces.filter((piece) => piece.split.length > 0).map((piece) => drawSplitBlock({ draw, piece }));
}
