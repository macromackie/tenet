/** Draws the answer of `tenet ask`: contract title, verdict, changers, suggestion, and evidence. */
import { Option } from 'effect';
import { cleanLine, cleanSource, splitChars } from '../clean/index.mts';
import type { Answer, Report, Source, Verdict } from '../model/index.mts';
import { findClause, measureTextWidth, renderRows, type Draw } from './format/index.mts';
import { markTone } from './paint/index.mts';
import { wrapText } from './words/index.mts';

const LOWERCASE_PATTERN = /^\p{Lowercase}$/v;

const VERDICT_OPENINGS = {
  depends: 'It depends. ',
  no: 'No. ',
  yes: 'Yes. ',
} as const satisfies Readonly<Record<Verdict, string>>;

const HOLDING_VERDICTS: ReadonlySet<Verdict> = new Set(['depends', 'no']);

type PrefixLinesInput = { readonly lines: readonly string[] };
type ConvertCaseInput = { readonly text: string };
type DescribeStatedChangersInput = { readonly by: Option.Option<string>; readonly on: Option.Option<string> };
type DescribeChangersInput = { readonly source: Source };
type BuildChangerLinesInput = { readonly answer: Answer; readonly report: Report; readonly width: number };
type BuildSuggestionBlockInput = { readonly answer: Answer; readonly width: number };
type PickSuggestionLeadInput = { readonly verdict: Option.Option<Verdict> };
type IsLowercaseOrSpaceInput = { readonly character: string };

/** Input of `drawAnswer`. */
type DrawAnswerInput = { readonly answer: Answer; readonly draw: Draw; readonly report: Report };

function formatIndented({ lines }: PrefixLinesInput): readonly string[] {
  return lines.map((line) => `  ${line}`);
}

function isLowercaseOrSpace({ character }: IsLowercaseOrSpaceInput): boolean {
  return LOWERCASE_PATTERN.test(character) || character === ' ';
}

function convertFirstLowercase({ text }: ConvertCaseInput): string {
  const characters = splitChars({ text });
  const first = characters[0];
  const second = characters[1];

  if (first !== undefined && second !== undefined && isLowercaseOrSpace({ character: second })) {
    return `${first.toLowerCase()}${characters.slice(1).join('')}`;
  }

  return text;
}

function convertFirstUppercase({ text }: ConvertCaseInput): string {
  const characters = splitChars({ text });
  const first = characters[0];

  if (first === undefined) {
    return '';
  }

  return `${first.toUpperCase()}${characters.slice(1).join('')}`;
}

function describeStatedChangers({ by, on }: DescribeStatedChangersInput): string {
  const named = Option.map(by, (name) => {
    const cleaned = cleanLine({ text: name });

    return convertFirstUppercase({ text: cleaned });
  });

  const who = Option.getOrElse(named, () => 'A person');
  const dated = Option.map(on, (date) => ` on ${cleanLine({ text: date })}`);
  const when = Option.getOrElse(dated, () => '');

  return `${who} stated that clause${when}, so only a person can change it.`;
}

function describeChangers({ source }: DescribeChangersInput): string {
  switch (source.type) {
    case 'derived': {
      return `Tenet derived that clause from ${cleanLine({ text: source.from })}, so changing it needs approval in the pull request.`;
    }
    case 'observed': {
      return 'Tenet observed that clause in the code, so Tenet may rewrite it.';
    }
    case 'pack': {
      return 'That clause comes from a pack, so it changes only with the pack.';
    }
    case 'stated': {
      const by = Option.fromNullishOr(source.by);
      const on = Option.fromNullishOr(source.on);

      return describeStatedChangers({ by, on });
    }
  }
}

function buildChangerLines({ answer, report, width }: BuildChangerLinesInput): readonly string[] {
  if (answer.verdict !== 'no') {
    return [];
  }

  return answer.clauses.flatMap((id) => {
    const clause = findClause({ contract: answer.contract, id, report });

    const lines = Option.map(clause, (found) => {
      const changers = describeChangers({ source: found.source });
      const wrapped = wrapText({ text: changers, width });

      return formatIndented({ lines: wrapped });
    });

    return Option.getOrElse(lines, () => []);
  });
}

function pickSuggestionLead({ verdict }: PickSuggestionLeadInput): string {
  if (Option.isSome(verdict) && HOLDING_VERDICTS.has(verdict.value)) {
    return 'What would hold:';
  }

  return 'Suggestion:';
}

function buildSuggestionBlock({ answer, width }: BuildSuggestionBlockInput): Option.Option<readonly string[]> {
  const raw = Option.fromNullishOr(answer.suggestion);
  const cleaned = Option.map(raw, (text) => cleanLine({ text }));
  const suggestion = Option.filter(cleaned, (text) => text.length > 0);
  const verdict = Option.fromNullishOr(answer.verdict);
  const lead = pickSuggestionLead({ verdict });

  return Option.map(suggestion, (text) => {
    const lower = convertFirstLowercase({ text });
    const wrapped = wrapText({ text: `${lead} ${lower}`, width });

    return formatIndented({ lines: wrapped });
  });
}

type BuildEvidenceRowsInput = { readonly answer: Answer; readonly draw: Draw };

function buildEvidenceRows({ answer, draw }: BuildEvidenceRowsInput): readonly string[] {
  const evidence = answer.evidence.map((item) => {
    const location = `${cleanLine({ text: item.path })}:${String(item.line)}`;

    return `${location}   ${cleanSource({ text: item.text }).text.trim()}`;
  });

  return renderRows({ draw, name: 'evidence', values: evidence });
}

/** Draws the blocks of a `tenet ask` answer. */
export function drawAnswer({ answer, draw, report }: DrawAnswerInput): readonly (readonly string[])[] {
  const width = measureTextWidth({ draw });
  const cleanContract = cleanLine({ text: answer.contract });
  const title = [markTone({ paint: draw.paint, text: cleanContract, tone: 'bold' })];
  const verdictOption = Option.fromNullishOr(answer.verdict);
  const mappedOpening = Option.map(verdictOption, (verdict) => VERDICT_OPENINGS[verdict]);
  const opening = Option.getOrElse(mappedOpening, () => '');
  const wrapped = wrapText({ text: `${opening}${answer.text}`, width });
  const body = [...formatIndented({ lines: wrapped }), ...buildChangerLines({ answer, report, width })];
  const suggestionBlock = buildSuggestionBlock({ answer, width });

  return [title, body, ...Option.toArray(suggestionBlock), buildEvidenceRows({ answer, draw })];
}
