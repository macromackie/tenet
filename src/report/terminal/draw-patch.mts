/** Draws the patch section of `tenet fix`: repaired clauses, per-file outcomes, acceptors, and diff. */
import { Option } from 'effect';
import { cleanLine, cleanSource, splitLines } from '../clean/index.mts';
import type { FileOutcome, Patch, PatchedFile, Report } from '../model/index.mts';
import { cleanAlignedPaths, findClause, renderHeader, renderRow, type Draw } from './format/index.mts';
import { markTone, type Tone } from './paint/index.mts';
import { fillToWidth } from './words/index.mts';

const ROW_NAME_WIDTH = 8;

type OutcomeStyle = { readonly note: string; readonly tone: Tone; readonly word: string };
type DrawFileLineInput = { readonly draw: Draw; readonly file: PatchedFile; readonly path: string; readonly width: number };
type FormatShownPathInput = { readonly note: string; readonly path: string; readonly width: number };
type DrawPatchFilesInput = { readonly draw: Draw; readonly patch: Patch };
type PickDiffToneInput = { readonly text: string };
type DrawDiffInput = { readonly diff: string; readonly draw: Draw };
type DrawFixedClausesInput = { readonly draw: Draw; readonly patch: Patch; readonly report: Report };

const OUTCOME_STYLES = {
  applied: { note: '', tone: 'holds', word: 'applied' },
  created: { note: '', tone: 'holds', word: 'created' },
  left_alone: { note: '   changed since the patch was made', tone: 'unverified', word: 'skipped' },
} as const satisfies Readonly<Record<FileOutcome, OutcomeStyle>>;

/** Input of `drawPatch`. */
type DrawPatchInput = { readonly draw: Draw; readonly patch: Patch; readonly report: Report };

function formatShownPath({ note, path, width }: FormatShownPathInput): string {
  if (note.length > 0) {
    return fillToWidth({ text: path, width });
  }

  return path;
}

function drawFileLine({ draw, file, path, width }: DrawFileLineInput): string {
  const style = OUTCOME_STYLES[file.outcome];
  const word = fillToWidth({ text: style.word, width: ROW_NAME_WIDTH });
  const badge = markTone({ paint: draw.paint, text: word, tone: style.tone });
  const shownPath = formatShownPath({ note: style.note, path, width });

  return `  ${badge}  ${shownPath}${style.note}`;
}

function drawPatchFiles({ draw, patch }: DrawPatchFilesInput): readonly string[] {
  const rawPaths = patch.files.map((file) => file.path);
  const aligned = cleanAlignedPaths({ paths: rawPaths });
  const lines: string[] = [];

  for (const [index, file] of patch.files.entries()) {
    const line = drawFileLine({ draw, file, path: aligned.paths[index] ?? '', width: aligned.width });

    lines.push(line);
  }

  return lines;
}

function pickDiffTone({ text }: PickDiffToneInput): Tone {
  if (text.startsWith('+++') || text.startsWith('---')) {
    return 'bold';
  }

  if (text.startsWith('+')) {
    return 'holds';
  }

  if (text.startsWith('-')) {
    return 'violated';
  }

  if (text.startsWith('@@')) {
    return 'gutter';
  }

  return 'dim';
}

function drawDiff({ diff, draw }: DrawDiffInput): readonly string[] {
  return splitLines({ text: diff }).map((line) => {
    const { text } = cleanSource({ text: line });

    if (text.length === 0) {
      return '';
    }

    const tone = pickDiffTone({ text });

    return `    ${markTone({ paint: draw.paint, text, tone })}`;
  });
}

function drawFixedClauses({ draw, patch, report }: DrawFixedClausesInput): readonly string[] {
  if (patch.fixes.length === 0) {
    return ['No clause needed a fix.'];
  }

  return patch.fixes.map((fix) => {
    const clause = findClause({ contract: fix.contract, id: fix.clause, report });
    const mapped = Option.map(clause, (found) => found.sentence);
    const sentence = Option.getOrElse(mapped, () => fix.clause);

    return renderHeader({ draw, name: fix.contract, text: sentence, tone: 'holds', word: 'fixed' });
  });
}

/** Draws the blocks of a `tenet fix` patch: fixed clauses, file outcomes with acceptors, and diff lines. */
export function drawPatch({ draw, patch, report }: DrawPatchInput): readonly (readonly string[])[] {
  const fixed = drawFixedClauses({ draw, patch, report });
  const files = [...drawPatchFiles({ draw, patch })];

  if (patch.accepted_by.length > 0) {
    const names = patch.accepted_by.map((name) => cleanLine({ text: name })).join(', ');
    const acceptedRow = renderRow({ draw, name: 'accepted', value: `by ${names}` });

    files.push(acceptedRow);
  }

  return [fixed, files, drawDiff({ diff: patch.diff, draw })];
}
