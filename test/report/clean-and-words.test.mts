/** Unit tests for `cleanLine`, `cleanSource`, number formatters, and quoted-phrase wrapping. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { cleanLine, cleanSource, formatCost, formatDuration, formatPercent, wrapText } from 'tenet/report';

function checkCleanLine(): void {
  const hostile = '\u{1B}[31mred\u{1B}[0m \u{1B}]8;;https://x\u{7}link\u{1B}]8;;\u{1B}\\ \u{202E}evil\u{7}\u{0}';
  const cleanedHostile = cleanLine({ text: hostile });
  const cleanedBreaks = cleanLine({ text: 'one\ntwo\r\n\tthree' });

  assert.equal(cleanedHostile, 'red link evil');
  assert.equal(cleanedBreaks, 'one two three');
}

function checkCleanSource(): void {
  const cleaned = cleanSource({ text: '\tx\u{1B}[1my  ' });

  assert.equal(cleaned.text, '    xy');
  assert.deepEqual(cleaned.columns, [0, 4, 5, 5, 5, 5, 5, 6, 7, 8]);
}

function checkSummaryNumberFormats(): void {
  const zeroCost = formatCost({ usd: 0 });
  const subCent = formatCost({ usd: 0.004 });
  const dollars = formatCost({ usd: 1.5 });
  const millis = formatDuration({ ms: 820 });
  const seconds = formatDuration({ ms: 1_240 });
  const minutes = formatDuration({ ms: 125_000 });
  const percent = formatPercent({ share: 0.81 });

  assert.deepEqual([zeroCost, subCent, dollars, millis, seconds, minutes, percent], [
    '$0',
    '$0.004',
    '$1.50',
    '820ms',
    '1.2s',
    '2m 05s',
    '81%',
  ]);
}

function checkWrapPreservesQuotedPhrase(): void {
  const text = 'No. A charge of 10.005 would refund 10.01, which breaks "A refund never exceeds its charge."';
  const wrapped = wrapText({ text, width: 78 });

  assert.deepEqual(wrapped, [
    'No. A charge of 10.005 would refund 10.01, which breaks',
    '"A refund never exceeds its charge."',
  ]);
}

void describe('clean and words helpers', () => {
  void it('strips ANSI escapes, OSC hyperlinks, controls, and bidi overrides', () => {
    checkCleanLine();
  });

  void it('maps source characters to display columns while expanding tabs and stripping escapes', () => {
    checkCleanSource();
  });

  void it('formats costs, durations, and percentages for the summary line', () => {
    checkSummaryNumberFormats();
  });

  void it('wraps text without breaking a quoted phrase', () => {
    checkWrapPreservesQuotedPhrase();
  });
});
