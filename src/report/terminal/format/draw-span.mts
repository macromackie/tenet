/** Draws a Rust-compiler-style framed source snippet for a `Span`. */
import { Option } from 'effect';
import { cleanLine, cleanSource, countChars } from '../../clean/index.mts';
import { markTone, type Paint, type Tone } from '../paint/index.mts';
import { fillToWidth } from '../words/index.mts';
import { renderLocation } from './render-location.mts';
import type { Draw, Shown, Span } from './types.mts';

const GUTTER_PADDING_COLUMNS = 2;
const MAX_SPAN_LINES = 4;
const END_LINES = 2;
const LEADING_WHITESPACE_PATTERN = /^\p{White_Space}+/v;

type FindLastLineInput = { readonly span: Span };
type ResolveColumnInput = { readonly column: number; readonly shown: Shown; readonly width: number };

type ResolveBoundInput = {
  readonly active: boolean;
  readonly bound: Option.Option<number>;
  readonly fallback: number;
  readonly shown: Shown;
  readonly width: number;
};

type FindUnderlineInput = { readonly shown: Shown; readonly span: Span };
type UnderlineRange = { readonly end: number; readonly start: number };
type BuildRangeInput = { readonly length: number; readonly start: number };
type ListLineNumbersInput = { readonly last: number; readonly start: number };
type ReadLinesInput = { readonly draw: Draw; readonly span: Span };
type FormatSpanLabelInput = { readonly isLast: boolean; readonly span: Span };
type FormatCodeSuffixInput = { readonly text: string };

type RenderUnderlineRowInput = {
  readonly isLast: boolean;
  readonly margin: string;
  readonly paint: Paint;
  readonly shown: Shown;
  readonly span: Span;
  readonly tone: Tone;
};

type RenderLineBlockInput = {
  readonly digits: number;
  readonly line: Shown;
  readonly margin: string;
  readonly paint: Paint;
  readonly previous: Option.Option<number>;
  readonly side: string;
  readonly span: Span;
  readonly tone: Tone;
};

type RenderBodyInput = {
  readonly digits: number;
  readonly margin: string;
  readonly paint: Paint;
  readonly shown: readonly Shown[];
  readonly side: string;
  readonly span: Span;
  readonly tone: Tone;
};

type RenderSpanLinesInput = {
  readonly paint: Paint;
  readonly shown: readonly Shown[];
  readonly span: Span;
  readonly tone: Tone;
};

/** Input of `drawSpan`. */
type DrawSpanInput = { readonly draw: Draw; readonly span: Span; readonly tone: Tone };

function findLastLine({ span }: FindLastLineInput): number {
  const validEnd = Option.filter(span.endLine, (end) => end >= span.line);

  return Option.getOrElse(validEnd, () => span.line);
}

function resolveColumn({ column, shown, width }: ResolveColumnInput): number {
  const index = Math.max(0, column - 1);
  const lastColumn = shown.columns.at(-1);

  return Math.min(shown.columns[index] ?? lastColumn ?? width, width);
}

function resolveBound({ active, bound, fallback, shown, width }: ResolveBoundInput): number {
  const activeBound = Option.filter(bound, () => active);
  const resolved = Option.map(activeBound, (column) => resolveColumn({ column, shown, width }));

  return Option.getOrElse(resolved, () => fallback);
}

function findUnderline({ shown, span }: FindUnderlineInput): UnderlineRange {
  const width = countChars({ text: shown.text });
  const trimmed = shown.text.replace(LEADING_WHITESPACE_PATTERN, '');
  const indent = width - countChars({ text: trimmed });
  const start = resolveBound({ active: shown.number === span.line, bound: span.column, fallback: indent, shown, width });
  const lastLine = findLastLine({ span });
  const end = resolveBound({ active: shown.number === lastLine, bound: span.endColumn, fallback: width, shown, width });

  return { end: Math.max(end, start + 1), start };
}

function buildRange({ length, start }: BuildRangeInput): readonly number[] {
  const numbers: number[] = [];

  for (let offset = 0; offset < length; offset += 1) {
    numbers.push(start + offset);
  }

  return numbers;
}

function listLineNumbers({ last, start }: ListLineNumbersInput): readonly number[] {
  const count = Math.max(0, last - start) + 1;

  if (count > MAX_SPAN_LINES) {
    const head = buildRange({ length: END_LINES, start });
    const tail = buildRange({ length: END_LINES, start: last - END_LINES + 1 });

    return [...head, ...tail];
  }

  return buildRange({ length: count, start });
}

function readLines({ draw, span }: ReadLinesInput): Option.Option<readonly Shown[]> {
  const last = findLastLine({ span });
  const numbers = listLineNumbers({ last, start: span.line });
  const shown: Shown[] = [];

  for (const number of numbers) {
    const raw = draw.sources.readLine({ line: number, path: span.path });

    if (Option.isNone(raw)) {
      return Option.none();
    }

    const cleaned = cleanSource({ text: raw.value });

    shown.push({ columns: cleaned.columns, number, text: cleaned.text });
  }

  return Option.some(shown);
}

function formatSpanLabel({ isLast, span }: FormatSpanLabelInput): string {
  const active = Option.filter(span.label, () => isLast);
  const cleaned = Option.map(active, (text) => cleanLine({ text }));
  const nonEmpty = Option.filter(cleaned, (text) => text.length > 0);
  const formatted = Option.map(nonEmpty, (text) => `  ${text}`);

  return Option.getOrElse(formatted, () => '');
}

function renderUnderlineRow({ isLast, margin, paint, shown, span, tone }: RenderUnderlineRowInput): string {
  const range = findUnderline({ shown, span });
  const underlineWidth = Math.max(0, range.end - range.start);
  const marks = paint.underline.repeat(underlineWidth);
  const labelText = formatSpanLabel({ isLast, span });
  const side = markTone({ paint, text: paint.frameSide, tone: 'gutter' });
  const pad = fillToWidth({ text: '', width: range.start });
  const marked = markTone({ paint, text: `${marks}${labelText}`, tone });

  return `${margin}${side} ${pad}${marked}`;
}

function formatCodeSuffix({ text }: FormatCodeSuffixInput): string {
  if (text.length === 0) {
    return '';
  }

  return ` ${text}`;
}

type RenderSkipRowsInput = {
  readonly line: Shown;
  readonly margin: string;
  readonly paint: Paint;
  readonly previous: Option.Option<number>;
};

function renderSkipRows({ line, margin, paint, previous }: RenderSkipRowsInput): readonly string[] {
  if (Option.isSome(previous) && previous.value + 1 < line.number) {
    return [`${margin}${markTone({ paint, text: paint.frameSkip, tone: 'gutter' })}`];
  }

  return [];
}

function renderLineBlock(input: RenderLineBlockInput): readonly string[] {
  const { digits, line, margin, paint, previous, side, span, tone } = input;
  const paddedNumber = String(line.number).padStart(digits, ' ');
  const numberText = markTone({ paint, text: paddedNumber, tone: 'gutter' });
  const rows = [...renderSkipRows({ line, margin, paint, previous }), ` ${numberText} ${side}${formatCodeSuffix({ text: line.text })}`];

  if (line.text.trim().length > 0) {
    const isLast = line.number === findLastLine({ span });
    const underline = renderUnderlineRow({ isLast, margin, paint, shown: line, span, tone });

    rows.push(underline);
  }

  return rows;
}

function renderBody({ digits, margin, paint, shown, side, span, tone }: RenderBodyInput): readonly string[] {
  const body: string[] = [];

  for (const [index, line] of shown.entries()) {
    const prior = Option.fromNullishOr(shown[index - 1]);
    const previous = Option.map(prior, (item) => item.number);
    const block = renderLineBlock({ digits, line, margin, paint, previous, side, span, tone });

    body.push(...block);
  }

  return body;
}

function renderSpanLines({ paint, shown, span, tone }: RenderSpanLinesInput): readonly string[] {
  const lengths = shown.map((line) => String(line.number).length);
  const digits = Math.max(1, ...lengths);
  const margin = fillToWidth({ text: '', width: digits + GUTTER_PADDING_COLUMNS });
  const side = markTone({ paint, text: paint.frameSide, tone: 'gutter' });
  const top = markTone({ paint, text: paint.frameTop, tone: 'gutter' });
  const close = markTone({ paint, text: ']', tone: 'gutter' });
  const header = `${margin}${top}${renderLocation({ span })}${close}`;
  const body = renderBody({ digits, margin, paint, shown, side, span, tone });
  const bottom = `${margin}${markTone({ paint, text: paint.frameBottom, tone: 'gutter' })}`;

  return [header, ...body, bottom];
}

/** Draws the framed snippet for `span`, or returns `Option.none()` when any line cannot be read. */
export function drawSpan({ draw, span, tone }: DrawSpanInput): Option.Option<readonly string[]> {
  const lines = readLines({ draw, span });

  return Option.map(lines, (shown) => renderSpanLines({ paint: draw.paint, shown, span, tone }));
}
