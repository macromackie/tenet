/** Draws clause cards for the requested states, grouping unexamined pack clauses into one summary line. */
import { Option } from 'effect';
import type { ClauseReport, Report, State } from '../model/index.mts';
import { drawClause } from './draw-clause.mts';
import type { Draw } from './format/index.mts';
import { markTone } from './paint/index.mts';
import { countItems, describeState } from './words/index.mts';

type IsPackUnexaminedInput = { readonly clause: ClauseReport };
type CountPackUnexaminedInput = { readonly report: Report };
type PackUnexaminedCounts = { readonly clauses: number; readonly contracts: number };
type PickVerbInput = { readonly count: number };
type DrawPackUnexaminedInput = { readonly draw: Draw; readonly report: Report };

/** Input of `drawCards`. */
type DrawCardsInput = {
  readonly draw: Draw;
  readonly report: Report;
  readonly states: readonly State[];
};

function isPackUnexamined({ clause }: IsPackUnexaminedInput): boolean {
  return clause.state === 'unverified' && clause.reason === 'not_examined' && clause.source.type === 'pack';
}

function countPackUnexamined({ report }: CountPackUnexaminedInput): PackUnexaminedCounts {
  let clauses = 0;
  let contracts = 0;

  for (const contract of report.contracts) {
    const count = contract.clauses.filter((clause) => isPackUnexamined({ clause })).length;

    if (count > 0) {
      clauses += count;
      contracts += 1;
    }
  }

  return { clauses, contracts };
}

function pickHaveVerb({ count }: PickVerbInput): string {
  if (count === 1) {
    return 'has';
  }

  return 'have';
}

function drawPackUnexamined({ draw, report }: DrawPackUnexaminedInput): Option.Option<readonly string[]> {
  const counts = countPackUnexamined({ report });

  if (counts.clauses === 0) {
    return Option.none();
  }

  const label = describeState({ state: 'unverified' });
  const badge = markTone({ paint: draw.paint, text: label, tone: 'unverified' });
  const clauseLabel = countItems({ many: 'pack clauses', number: counts.clauses, one: 'pack clause' });
  const contractLabel = countItems({ many: 'contracts', number: counts.contracts, one: 'contract' });
  const verb = pickHaveVerb({ count: counts.clauses });

  return Option.some([`${badge}  ${clauseLabel} in ${contractLabel} ${verb} no exam yet. Their pack ships without one, so they are not checked.`]);
}

/** Draws cards for every clause in each requested state, followed by the unexamined pack summary when relevant. */
export function drawCards({ draw, report, states }: DrawCardsInput): readonly (readonly string[])[] {
  const blocks = states.flatMap((state) =>
    report.contracts.flatMap((contract) =>
      contract.clauses
        .filter((clause) => clause.state === state && !isPackUnexamined({ clause }))
        .map((clause) => drawClause({ clause, contract, draw })),
    ),
  );

  if (!states.includes('unverified')) {
    return blocks;
  }

  const packLine = drawPackUnexamined({ draw, report });

  return [...blocks, ...Option.toArray(packLine)];
}
