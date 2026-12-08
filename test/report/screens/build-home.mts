/** Builds the `home` screen report fixture. */
import { createSummary, type Report } from 'tenet/report';
import { buildPiece, buildReport } from '../builders/index.mts';

/** Builds the `home` golden report matching `screens::home::build_home`. */
export function buildHome(): Report {
  const importer = buildPiece({
    holds: 1,
    kind: 'mixed',
    path: 'packages/importer/',
    split: [
      { kind: 'function', path: 'packages/importer/parse/' },
      { kind: 'machine', path: 'packages/importer/jobs/' },
    ],
    unverified: 4,
    violated: 0,
  });

  return {
    ...buildReport({ command: 'home', contracts: 38 }),
    next: [{ command: 'tenet review', why: '3 questions need you.' }],
    pieces: [
      buildPiece({ holds: 10, kind: 'function', path: 'packages/billing/', unverified: 0, violated: 0 }),
      buildPiece({ holds: 5, kind: 'boundary', path: 'packages/api/', unverified: 0, violated: 2 }),
      importer,
    ],
    summary: { ...createSummary(), catch_rate: 0.81, questions: 3, script_share: 0.74 },
  };
}
