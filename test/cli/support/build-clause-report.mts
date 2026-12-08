/** Builds a `Report` with one clause of contract `refunds` in a given state. */
import { type Command, createSummary, type Report, type State } from 'tenet/report';
import { buildBaseReport } from './build-base-report.mts';

/** Input of `buildClauseReport`. */
type BuildClauseReportInput = Readonly<{
  command: Command;
  state: State;
}>;

type CountStateInput = Readonly<{ expected: State; state: State }>;

function countState({ expected, state }: CountStateInput): number {
  if (state === expected) {
    return 1;
  }

  return 0;
}

/** Creates a `Report` of `command` containing one `refunds` clause in `state`. */
export function buildClauseReport({ command, state }: BuildClauseReportInput): Report {
  const base = buildBaseReport({ command });
  const summaryBase = createSummary();

  const clause = {
    by: 'script' as const,
    cached: false,
    findings: [],
    id: 'a-refund-never-exceeds-its-charge',
    sentence: 'A refund never exceeds its charge.',
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' as const },
    state,
  };

  return {
    ...base,
    contracts: [{ clauses: [clause], dir: '.contracts/refunds', name: 'refunds' }],
    summary: {
      ...summaryBase,
      holds: countState({ expected: 'holds', state }),
      unverified: countState({ expected: 'unverified', state }),
      violated: countState({ expected: 'violated', state }),
    },
  };
}
