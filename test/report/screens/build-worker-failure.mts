/** Builds the `failure-worker` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildReport } from '../builders/index.mts';

/** Builds the `failure-worker` golden report matching `screens::failure::build_worker_failure`. */
export function buildWorkerFailure(): Report {
  return {
    ...buildReport({ command: 'check', contracts: 9 }),
    failure: {
      code: 'sandbox_unavailable',
      help: 'Install bubblewrap 0.7 or later, or run Tenet where Docker is available.',
      message: 'The sandbox could not start, so no check ran.',
    },
  };
}
