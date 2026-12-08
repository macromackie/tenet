/** Renders a single open question card of `tenet review` at `index`, or `Option.none()` when out of range. */
import { Option } from 'effect';
import type { Report, SourceLines, Terminal } from '../model/index.mts';
import { drawQuestion } from './draw-question.mts';
import { createDraw } from './format/index.mts';
import { joinBlocks } from './join-blocks.mts';

function readNoLine(): Option.Option<string> {
  return Option.none();
}

const NO_SOURCES = { readLine: readNoLine } as const satisfies SourceLines;

/** Input of `renderQuestion`. */
type RenderQuestionInput = {
  readonly index: number;
  readonly report: Report;
  readonly terminal: Terminal;
};

/** Renders the card of the open question at 0-based `index`, ending with a newline, or `Option.none()`. */
export function renderQuestion({ index, report, terminal }: RenderQuestionInput): Option.Option<string> {
  const question = Option.fromNullishOr(report.questions[index]);

  return Option.map(question, (item) => {
    const draw = createDraw({ sources: NO_SOURCES, terminal });
    const blocks = drawQuestion({ draw, index, question: item, total: report.questions.length });

    return joinBlocks({ blocks });
  });
}
