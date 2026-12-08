/** Renders the pull-request Markdown comment for a `Report`. */
import { Option } from 'effect';
import { cleanLine, countChars } from './clean/index.mts';
import type { ClauseReport, ContractReport, DecidedBy, Question, Reason, Report, SourceLines, Terminal } from './model/index.mts';
import { createDraw, drawCards } from './terminal/index.mts';

const FENCE_MIN_MARKS = 3;
const GAP_SPACES = 3;
const ESCAPE_CHARS: ReadonlySet<string> = new Set(['\\', '`', '*', '_', '[', ']', '<', '>', '|', '#', '@', '!', '~']);
const ASKED_REASONS: ReadonlySet<Reason> = new Set(['behavior_changed', 'disagreement']);
const READING_DECIDERS: ReadonlySet<DecidedBy> = new Set(['reading', 'second_reader']);
const FENCED_TERMINAL = { isColorAllowed: false, isTerminal: false, isUtf8: true, width: 100 } as const satisfies Terminal;

const QUESTION_KIND_LABELS = {
  behavior_change: 'behavior change',
  disagreement: 'disagreement',
  failing_derived: 'failing derived clause',
  new_clause: 'new clause',
  pack_update: 'pack update',
  split: 'split',
  unclear_bug: 'unclear bug',
} as const satisfies Readonly<Record<Question['kind'], string>>;

type ClauseEntry = { readonly clause: ClauseReport; readonly contract: ContractReport };
type SummaryRow = { readonly label: string; readonly values: readonly string[] };
type TextInput = { readonly text: string };
type FillTextInput = { readonly text: string; readonly width: number };
type QuoteClauseInput = { readonly clause: ClauseReport; readonly contract: ContractReport };
type ReportOnlyInput = { readonly report: Report };
type IsUnaskedUnverifiedInput = { readonly clause: ClauseReport };
type PickLabelInput = { readonly index: number; readonly label: string };
type RenderRowLinesInput = { readonly row: SummaryRow; readonly width: number };

/** Input of `renderPullRequest`. */
type RenderPullRequestInput = { readonly report: Report; readonly sources: SourceLines };

function fillRight({ text, width }: FillTextInput): string {
  const length = countChars({ text });

  if (length >= width) {
    return text;
  }

  return `${text}${' '.repeat(width - length)}`;
}

function escapeMarkdown({ text }: TextInput): string {
  const parts: string[] = [];

  for (const character of cleanLine({ text })) {
    if (ESCAPE_CHARS.has(character)) {
      parts.push(`\\${character}`);
    } else {
      parts.push(character);
    }
  }

  return parts.join('');
}

function renderFence({ text }: TextInput): string {
  const runs = text.split(/[^`]+/v);
  const runLengths = runs.map((run) => run.length);
  const longest = Math.max(0, ...runLengths);
  const markCount = Math.max(longest + 1, FENCE_MIN_MARKS);
  const marks = '`'.repeat(markCount);

  return `${marks}text\n${text}\n${marks}`;
}

function trimFinalPeriod({ text }: TextInput): string {
  if (text.endsWith('.')) {
    return text.slice(0, -1);
  }

  return text;
}

function quoteClause({ clause, contract }: QuoteClauseInput): string {
  const sentence = cleanLine({ text: clause.sentence });
  const trimmed = trimFinalPeriod({ text: sentence });

  return `${cleanLine({ text: contract.name })}: "${trimmed}"`;
}

function listClauses({ report }: ReportOnlyInput): readonly ClauseEntry[] {
  return report.contracts.flatMap((contract) => contract.clauses.map((clause) => ({ clause, contract })));
}

function isUnaskedUnverified({ clause }: IsUnaskedUnverifiedInput): boolean {
  if (clause.state !== 'unverified') {
    return false;
  }

  return clause.reason === undefined || !ASKED_REASONS.has(clause.reason);
}

function renderEditLines({ report }: ReportOnlyInput): readonly string[] {
  const edits: string[] = [];

  for (const change of report.changes) {
    const clauseEdit = Option.fromNullishOr(change.clause);

    if (Option.isSome(clauseEdit)) {
      const before = cleanLine({ text: clauseEdit.value.before });
      const after = cleanLine({ text: clauseEdit.value.after });

      edits.push(`    "${before}"  became  "${after}"`);
    }
  }

  if (edits.length === 0) {
    return [];
  }

  return ['  Changed clause, needs your approval:', ...edits];
}

function renderChangeLines({ report }: ReportOnlyInput): readonly string[] {
  const editLines = renderEditLines({ report });

  const drafted = report.changes
    .filter((change) => change.action === 'created' && change.path.endsWith('CONTRACT.md'))
    .map((change) => cleanLine({ text: change.what }));

  const onlyDraft = drafted[0];

  if (drafted.length === 1 && onlyDraft !== undefined) {
    return [...editLines, `  New code: 1 contract ${onlyDraft}`];
  }

  if (drafted.length > 1) {
    const countLine = `  New code: ${String(drafted.length)} contracts`;

    return [...editLines, countLine, ...drafted.map((what) => `    ${what}`)];
  }

  return editLines;
}

function buildQuestionRows({ report }: ReportOnlyInput): readonly SummaryRow[] {
  const kindList = report.questions.map((item) => item.kind);
  const uniqueKinds = [...new Set(kindList)].toSorted();

  return uniqueKinds.map((kind) => {
    const texts = report.questions.filter((item) => item.kind === kind).map((item) => cleanLine({ text: item.text }));

    return { label: `? ${String(texts.length)} ${QUESTION_KIND_LABELS[kind]}`, values: texts };
  });
}

function buildHoldingRows({ report }: ReportOnlyInput): readonly SummaryRow[] {
  const holding = listClauses({ report })
    .map((entry) => entry.clause)
    .filter((clause) => clause.state === 'holds');

  if (holding.length === 0) {
    return [];
  }

  const scripts = holding.filter((clause) => clause.by === 'script').length;
  const readings = holding.filter((clause) => READING_DECIDERS.has(clause.by)).length;

  return [{ label: `\u{2713} ${String(holding.length)} hold`, values: [`${String(scripts)} by script, ${String(readings)} by reading`] }];
}

type ClausesInput = { readonly clauses: readonly ClauseEntry[] };

function buildViolatedRows({ clauses }: ClausesInput): readonly SummaryRow[] {
  const violated = clauses.filter((entry) => entry.clause.state === 'violated').map((entry) => quoteClause(entry));

  if (violated.length === 0) {
    return [];
  }

  return [{ label: `\u{00D7} ${String(violated.length)} violated`, values: violated }];
}

function buildOpenRows({ clauses }: ClausesInput): readonly SummaryRow[] {
  const open = clauses.filter((entry) => isUnaskedUnverified({ clause: entry.clause })).map((entry) => quoteClause(entry));

  if (open.length === 0) {
    return [];
  }

  return [{ label: `? ${String(open.length)} unverified`, values: open }];
}

function buildSummaryRows({ report }: ReportOnlyInput): readonly SummaryRow[] {
  const clauses = listClauses({ report });

  return [
    ...buildHoldingRows({ report }),
    ...buildViolatedRows({ clauses }),
    ...buildQuestionRows({ report }),
    ...buildOpenRows({ clauses }),
  ];
}

function pickRowLabel({ index, label }: PickLabelInput): string {
  if (index === 0) {
    return label;
  }

  return '';
}

function renderRowLines({ row, width }: RenderRowLinesInput): readonly string[] {
  const lines: string[] = [];

  for (const [index, value] of row.values.entries()) {
    const shown = pickRowLabel({ index, label: row.label });
    const filled = fillRight({ text: shown, width });

    lines.push(`  ${filled}${value}`);
  }

  return lines;
}

function formatKeeperHeader({ report }: ReportOnlyInput): string {
  const keepers = report.contracts.length;

  if (keepers === 1) {
    return '1 keeper reviewed this change';
  }

  return `${String(keepers)} keepers reviewed this change`;
}

function renderSummaryBlock({ report }: ReportOnlyInput): string {
  const rows = buildSummaryRows({ report });
  const labelWidths = rows.map((row) => countChars({ text: row.label }));
  const width = Math.max(0, ...labelWidths) + GAP_SPACES;
  const lines = [formatKeeperHeader({ report }), ...rows.flatMap((row) => renderRowLines({ row, width }))];
  const changes = renderChangeLines({ report });

  if (changes.length > 0) {
    lines.push('', ...changes);
  }

  return lines.join('\n');
}

function renderQuestionList({ report }: ReportOnlyInput): string {
  const lines = report.questions.flatMap((question) => {
    const detailOption = Option.fromNullishOr(question.detail);
    const formattedDetail = Option.map(detailOption, (text) => ` ${escapeMarkdown({ text })}`);
    const detail = Option.getOrElse(formattedDetail, () => '');
    const header = `- **${escapeMarkdown({ text: question.contract })}**: ${escapeMarkdown({ text: question.text })}${detail}`;

    const optionLines = question.options.map((option) => {
      const command = `tenet review ${cleanLine({ text: question.id })} ${cleanLine({ text: option.key })}`;

      return `  - \`${command}\`: ${escapeMarkdown({ text: option.label })}`;
    });

    return [header, ...optionLines];
  });

  return lines.join('\n');
}

type RenderViolationPartsInput = { readonly cards: readonly (readonly string[])[] };

function renderViolationParts({ cards }: RenderViolationPartsInput): readonly string[] {
  if (cards.length === 0) {
    return [];
  }

  const fencedCards = cards.map((card) => {
    const text = card.join('\n');

    return renderFence({ text });
  });

  return ['### Violations', ...fencedCards];
}

/** Renders the pull request Markdown comment: summary fence, violation fences, and open question list. */
export function renderPullRequest({ report, sources }: RenderPullRequestInput): string {
  const draw = createDraw({ sources, terminal: FENCED_TERMINAL });
  const summary = renderSummaryBlock({ report });
  const cards = drawCards({ draw, report, states: ['violated'] });
  const parts = [renderFence({ text: summary }), ...renderViolationParts({ cards })];

  if (report.questions.length > 0) {
    const questionList = renderQuestionList({ report });

    parts.push('### Questions', questionList);
  }

  return `${parts.join('\n\n')}\n`;
}
