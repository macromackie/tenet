/** Draws the command-specific body blocks of a terminal report. */
import { Option } from 'effect';
import type { Report, State } from '../model/index.mts';
import { drawAnswer } from './draw-answer.mts';
import { drawCards } from './draw-cards.mts';
import { drawFunnel } from './draw-funnel.mts';
import { drawMap } from './draw-map.mts';
import { drawPatch } from './draw-patch.mts';
import { drawQuestion } from './draw-question.mts';
import { drawSplits } from './draw-splits.mts';
import type { Draw } from './format/index.mts';

const UNSETTLED_STATES = ['violated', 'unverified'] as const satisfies readonly State[];
const REQUIRE_STATES = ['violated', 'unverified', 'holds'] as const satisfies readonly State[];

/** Input of `drawBody`. */
type DrawBodyInput = { readonly draw: Draw; readonly report: Report };

function drawAskBody({ draw, report }: DrawBodyInput): readonly (readonly string[])[] {
  const answerOption = Option.fromNullishOr(report.answer);
  const drawn = Option.map(answerOption, (answer) => drawAnswer({ answer, draw, report }));

  return Option.getOrElse(drawn, () => []);
}

function drawFixBody({ draw, report }: DrawBodyInput): readonly (readonly string[])[] {
  const patchOption = Option.fromNullishOr(report.patch);
  const drawn = Option.map(patchOption, (patch) => drawPatch({ draw, patch, report }));

  return Option.getOrElse(drawn, () => []);
}

function drawImproveBody({ draw, report }: DrawBodyInput): readonly (readonly string[])[] {
  const funnelOption = Option.fromNullishOr(report.funnel);
  const drawnFunnel = Option.map(funnelOption, (funnel) => drawFunnel({ draw, funnel, summary: report.summary }));

  return [...Option.toArray(drawnFunnel), ...drawCards({ draw, report, states: UNSETTLED_STATES })];
}

function drawReviewQuestions({ draw, report }: DrawBodyInput): readonly (readonly string[])[] {
  const blocks: (readonly string[])[] = [];
  const total = report.questions.length;

  for (const [index, question] of report.questions.entries()) {
    const card = drawQuestion({ draw, index, question, total });

    blocks.push(...card);
  }

  return blocks;
}

/** Draws the main body blocks specific to `report.command`. */
export function drawBody({ draw, report }: DrawBodyInput): readonly (readonly string[])[] {
  switch (report.command) {
    case 'ask': {
      return drawAskBody({ draw, report });
    }
    case 'check': {
      return drawCards({ draw, report, states: UNSETTLED_STATES });
    }
    case 'fix': {
      return drawFixBody({ draw, report });
    }
    case 'home': {
      return drawMap({ draw, report });
    }
    case 'improve': {
      return drawImproveBody({ draw, report });
    }
    case 'require': {
      return drawCards({ draw, report, states: REQUIRE_STATES });
    }
    case 'review': {
      return drawReviewQuestions({ draw, report });
    }
    case 'scan': {
      return [
        ...drawMap({ draw, report }),
        ...drawSplits({ draw, pieces: report.pieces }),
        ...drawCards({ draw, report, states: UNSETTLED_STATES }),
      ];
    }
  }
}
