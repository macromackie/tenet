/** Builds the `check-holds` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildCounts, buildReport } from '../builders/index.mts';

/** Builds the `check-holds` golden report matching `screens::check::check_holds`. */
export function buildCheckHolds(): Report {
  return {
    ...buildReport({ command: 'check', contracts: 4 }),
    summary: {
      ...buildCounts({ holds: 12, unverified: 0, violated: 0 }),
      by_reading: 3,
      by_script: 9,
      cached: 4,
      duration_ms: 640,
    },
  };
}
