/** Tests of terminal color gating, ASCII fallback glyphs, and hostile control-character stripping. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  createMapSources,
  NO_SOURCES,
  renderJson,
  renderPullRequest,
  renderTerminal,
  type Report,
  type SourceLines,
} from 'tenet/report';
import { buildClause, buildContract, buildFinding, buildQuestion, buildReport, PLAIN_TERMINAL } from './builders/index.mts';
import { listScreens, type GoldenScreen } from './list-screens.mts';
import { buildAsk, buildCheckViolated } from './screens/index.mts';

const HOSTILE = '\u{1B}[31m\u{1B}]8;;http://x\u{7}\u{202E}\u{0}\u{8}';
const ASCII_ALPHA_PATTERN = /^[A-Za-z]$/v;
const CONTROL_CHAR_PATTERN = /^\p{Cc}$/v;
const UNICODE_BOX_CHARS: ReadonlySet<string> = new Set(['\u{256D}', '\u{2570}', '\u{2502}', '\u{2500}', '\u{2588}', '\u{2591}', '\u{2506}']);

type StripAnsiInput = { readonly text: string };
type CharInput = { readonly character: string };
type HostileFixture = { readonly report: Report; readonly sources: SourceLines };
type ScreenInput = { readonly entry: GoldenScreen };
type RenderingsInput = { readonly renderings: readonly string[] };

function stripAnsi({ text }: StripAnsiInput): string {
  const out: string[] = [];
  let isEscaping = false;

  for (const character of text) {
    if (character === '\u{1B}') {
      isEscaping = true;
    } else if (isEscaping) {
      isEscaping = !ASCII_ALPHA_PATTERN.test(character);
    } else {
      out.push(character);
    }
  }

  return out.join('');
}

function isBareControl({ character }: CharInput): boolean {
  return CONTROL_CHAR_PATTERN.test(character) && character !== '\n';
}

function isUnsafe({ character }: CharInput): boolean {
  return isBareControl({ character }) || character === '\u{202E}';
}

function assertColoredMatchesPlain({ entry }: ScreenInput): void {
  const plain = renderTerminal({ report: entry.report, sources: entry.sources, terminal: PLAIN_TERMINAL });

  const colored = renderTerminal({
    report: entry.report,
    sources: entry.sources,
    terminal: { ...PLAIN_TERMINAL, isTerminal: true },
  });

  const hasEscape = colored.includes('\u{1B}');
  const stripped = stripAnsi({ text: colored });

  assert.equal(hasEscape, true);
  assert.equal(stripped, plain);
}

function assertAsciiReplacesBoxChars({ entry }: ScreenInput): void {
  const ascii = renderTerminal({
    report: entry.report,
    sources: entry.sources,
    terminal: { ...PLAIN_TERMINAL, isUtf8: false },
  });

  const hasTop = ascii.includes('    |-[packages/api/src/timeouts.ts:41:14]\n 41 |   const ms');
  const hasUnderline = ascii.includes('    |              ^^^^^^^^^^^^^^^^^^^^^^^^^^  0 falls');
  const hasBottom = ascii.includes('    |-\n');

  assert.equal(hasTop && hasUnderline && hasBottom, true);

  for (const character of ascii) {
    const isBoxChar = UNICODE_BOX_CHARS.has(character);

    assert.equal(isBoxChar, false);
  }
}

function checkColorAndAsciiLayout(): void {
  const entry = listScreens().find((screen) => screen.name === 'check-violated');

  assert.notEqual(entry, undefined);

  if (entry !== undefined) {
    assertColoredMatchesPlain({ entry });
    assertAsciiReplacesBoxChars({ entry });
  }
}

function checkColorRequiresTerminalAndPermission(): void {
  const report = buildCheckViolated();
  const ttyAllowed = renderTerminal({ report, sources: NO_SOURCES, terminal: { ...PLAIN_TERMINAL, isColorAllowed: true, isTerminal: true } });
  const ttyNoColor = renderTerminal({ report, sources: NO_SOURCES, terminal: { ...PLAIN_TERMINAL, isColorAllowed: false, isTerminal: true } });
  const pipeAllowed = renderTerminal({ report, sources: NO_SOURCES, terminal: { ...PLAIN_TERMINAL, isColorAllowed: true, isTerminal: false } });
  const ttyHasColor = ttyAllowed.includes('\u{1B}');
  const noColorHasColor = ttyNoColor.includes('\u{1B}');
  const pipeHasColor = pipeAllowed.includes('\u{1B}');

  assert.equal(ttyHasColor, true);
  assert.equal(noColorHasColor, false);
  assert.equal(pipeHasColor, false);
}

function buildHostileFixture(): HostileFixture {
  const found = buildFinding({
    column: 1,
    endColumn: 4,
    foundBy: `by${HOSTILE}`,
    label: `label${HOSTILE}`,
    line: 1,
    observed: `seen${HOSTILE}`,
    path: `a${HOSTILE}.ts`,
  });

  const clause = buildClause({
    by: 'reading',
    findings: [found],
    sentence: `A${HOSTILE} breaks.`,
    source: { by: `x${HOSTILE}`, on: '2026', type: 'stated' },
    state: 'violated',
  });

  const broken = buildContract({ clauses: [clause], kind: 'function', name: 'a' });
  const fileTexts = new Map<string, string>([[`a${HOSTILE}.ts`, `let${HOSTILE} x = 1;`]]);
  const asked = buildQuestion({ contract: 'a', detail: HOSTILE, id: 'q-1', path: HOSTILE, text: `Why${HOSTILE}?` });

  const report: Report = {
    ...buildReport({ command: 'check', contracts: 1 }),
    contracts: [broken],
    next: [{ command: HOSTILE, why: HOSTILE }],
    notices: [HOSTILE],
    questions: [asked],
  };

  return { report, sources: createMapSources({ files: fileTexts }) };
}

function buildHostileAskReport(): Report {
  const askBase = buildAsk();

  assert.notEqual(askBase.answer, undefined);

  if (askBase.answer === undefined) {
    return askBase;
  }

  return { ...askBase, answer: { ...askBase.answer, text: `${askBase.answer.text}${HOSTILE}` } };
}

function assertAllSafe({ renderings }: RenderingsInput): void {
  for (const text of renderings) {
    const shown = JSON.stringify(text);

    for (const character of text) {
      const unsafe = isUnsafe({ character });

      assert.equal(unsafe, false, `unsafe character in rendering: ${shown}`);
    }
  }
}

function checkHostileTextReachesNoRendering(): void {
  const { report: base, sources } = buildHostileFixture();
  const review: Report = { ...base, command: 'review' };
  const askReport = buildHostileAskReport();

  const renderings = [
    renderTerminal({ report: base, sources, terminal: PLAIN_TERMINAL }),
    renderTerminal({ report: review, sources, terminal: PLAIN_TERMINAL }),
    renderPullRequest({ report: base, sources }),
    renderTerminal({ report: askReport, sources, terminal: PLAIN_TERMINAL }),
  ];

  assertAllSafe({ renderings });

  const json = renderJson({ report: base });

  for (const character of json) {
    const bare = isBareControl({ character });

    assert.equal(bare, false, 'JSON must escape bare control characters');
  }
}

void describe('color, ASCII, and hostile text stripping', () => {
  void it('keeps identical layout under color and replaces box characters in ASCII mode', () => {
    checkColorAndAsciiLayout();
  });

  void it('enables color only when stdout is a terminal and NO_COLOR is unset', () => {
    checkColorRequiresTerminalAndPermission();
  });

  void it('strips ANSI escapes, controls, and bidi overrides from every rendering', () => {
    checkHostileTextReachesNoRendering();
  });
});
