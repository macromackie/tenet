import { TextEditError } from './text-edit-error.mts';

const MAX_PREVIEW_CHARS = 96;
const MAX_NEARBY_HINTS = 3;
const MAX_MATCH_LINE_HINTS = 8;
const MIN_ANCHOR_CHARS = 6;
const ESCAPED_NEWLINE = String.raw`\n`;

type CollectNearbyLinesInput = Readonly<{ current: string; find: string }>;
type ScanAnchorHitsInput = Readonly<{ anchor: string; lines: readonly string[] }>;
type FormatAnchorHitInput = Readonly<{ index: number; line: string }>;

type BuildEditErrorInput = Readonly<{
  current: string;
  find: string;
  kind: 'ambiguous' | 'missing';
  matchLines?: readonly number[];
}>;

type FormatMissingMessageInput = Omit<BuildEditErrorInput, 'kind'>;

function formatPreview(text: string): string {
  const withoutCr = text.replaceAll('\r', '');
  const singleLine = withoutCr.replaceAll('\n', ESCAPED_NEWLINE);

  if (singleLine.length <= MAX_PREVIEW_CHARS) {
    return singleLine;
  }

  return `${singleLine.slice(0, MAX_PREVIEW_CHARS)}...`;
}

function findAnchorLine(find: string): string {
  for (const line of find.split('\n')) {
    const trimmed = line.trim();

    if (trimmed.length >= MIN_ANCHOR_CHARS) {
      return trimmed;
    }
  }

  return find.trim();
}

function formatAnchorHit({ index, line }: FormatAnchorHitInput): string {
  const lineNumber = String(index + 1);
  const trimmedLine = line.trim();
  const preview = formatPreview(trimmedLine);

  return `L${lineNumber}: ${preview}`;
}

function scanAnchorHits({ anchor, lines }: ScanAnchorHitsInput): readonly string[] {
  const hits: string[] = [];

  for (const [index, line] of lines.entries()) {
    if (!line.includes(anchor)) {
      continue;
    }

    const hit = formatAnchorHit({ index, line });

    hits.push(hit);

    if (hits.length >= MAX_NEARBY_HINTS) {
      break;
    }
  }

  return hits;
}

function collectNearbyLines({ current, find }: CollectNearbyLinesInput): readonly string[] {
  const anchor = findAnchorLine(find);

  if (anchor.length === 0) {
    return [];
  }

  const lines = current.split('\n');

  return scanAnchorHits({ anchor, lines });
}

function formatMissingMessage({ current, find }: FormatMissingMessageInput): string {
  const formatted = formatPreview(find);
  const preview = JSON.stringify(formatted);
  const nearby = collectNearbyLines({ current, find });

  if (nearby.length > 0) {
    const joined = nearby.join(' | ');
    const hints = JSON.stringify(joined);

    return `target ${preview} was not found; similar lines ${hints}`;
  }

  return `target ${preview} was not found`;
}

function formatMatchLines(matchLines?: readonly number[]): string {
  if (matchLines === undefined || matchLines.length === 0) {
    return '';
  }

  const shown = matchLines.slice(0, MAX_MATCH_LINE_HINTS).map((line) => `L${String(line)}`);
  const joined = shown.join(', ');

  if (matchLines.length > MAX_MATCH_LINE_HINTS) {
    return ` (lines ${joined}, ...)`;
  }

  return ` (lines ${joined})`;
}

/** Build a diagnostic for an edit target that is missing or matches more than once. */
export function buildEditError({ current, find, kind, matchLines }: BuildEditErrorInput): TextEditError {
  if (kind === 'missing') {
    const missingMessage = formatMissingMessage({ current, find });

    return new TextEditError({ message: missingMessage });
  }

  const formatted = formatPreview(find);
  const preview = JSON.stringify(formatted);
  const lineSuffix = formatMatchLines(matchLines);
  const message = `target ${preview} matched more than once${lineSuffix}; give line or occurrence`;

  return new TextEditError({ message });
}
