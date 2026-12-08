/** Draws the card of one open question in `tenet review`: index, location, asker, prompt, and keys. */
import { Option } from 'effect';
import { cleanLine } from '../clean/index.mts';
import type { QuestionReport } from '../model/index.mts';
import { measureTextWidth, type Draw } from './format/index.mts';
import { markTone } from './paint/index.mts';
import { wrapText } from './words/index.mts';

type DescribeAskerInput = { readonly question: QuestionReport };
type BuildPathPartInput = { readonly question: QuestionReport };
type BuildTitlePartsInput = { readonly index: number; readonly question: QuestionReport; readonly total: number };

/** Input of `drawQuestion`. */
type DrawQuestionInput = {
  readonly draw: Draw;
  readonly index: number;
  readonly question: QuestionReport;
  readonly total: number;
};

function describeAsker({ question }: DescribeAskerInput): string {
  switch (question.asked_by) {
    case 'examiner': {
      return 'the examiner';
    }
    case 'keeper': {
      return `the keeper of ${cleanLine({ text: question.contract })}`;
    }
    case 'lead': {
      return 'the lead';
    }
  }
}

function buildPathPart({ question }: BuildPathPartInput): Option.Option<string> {
  const pathOption = Option.fromNullishOr(question.path);

  return Option.map(pathOption, (rawPath) => {
    const path = cleanLine({ text: rawPath });
    const lineOption = Option.fromNullishOr(question.line);
    const withLine = Option.map(lineOption, (line) => `${path}:${String(line)}`);

    return Option.getOrElse(withLine, () => path);
  });
}

function buildTitleParts({ index, question, total }: BuildTitlePartsInput): readonly string[] {
  const pathPart = buildPathPart({ question });
  const pathParts = Option.toArray(pathPart);

  return [`${String(index + 1)} of ${String(total)}`, ...pathParts, `asked by ${describeAsker({ question })}`];
}

/** Draws the three blocks of a single open question card: header, wrapped body, and option keys. */
export function drawQuestion({ draw, index, question, total }: DrawQuestionInput): readonly (readonly string[])[] {
  const width = measureTextWidth({ draw });
  const titleText = buildTitleParts({ index, question, total }).join('   ');
  const title = markTone({ paint: draw.paint, text: titleText, tone: 'bold' });
  const detailOption = Option.fromNullishOr(question.detail);
  const mappedDetail = Option.map(detailOption, (detail) => wrapText({ text: detail, width }));
  const detailLines = Option.getOrElse(mappedDetail, () => []);
  const text = [...wrapText({ text: question.text, width }), ...detailLines].map((line) => `  ${line}`);

  const keys = [
    ...question.options.map((option) => `  [${cleanLine({ text: option.key })}] ${cleanLine({ text: option.label })}`),
    '  [s] skip',
  ];

  return [[title], text, keys];
}
