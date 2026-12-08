/** Builds the `home-empty` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildReport } from '../builders/index.mts';

/** Builds the `home-empty` golden report matching `screens::home::build_empty_home`. */
export function buildEmptyHome(): Report {
  return {
    ...buildReport({ command: 'home', contracts: 0 }),
    next: [{ command: 'tenet scan', why: 'Nothing is under contract yet.' }],
    notices: ['Node 22.19 or later is not on PATH, and tenet scan needs it.'],
  };
}
