/** Builds a `ClauseReport` fixture for tests. */
import type { ClauseReport, DecidedBy, FindingReport, Reason, Source, State } from 'tenet/report';
import { deriveSlug } from './derive-slug.mts';

/** Input of `buildClause`. */
type BuildClauseInput = {
  readonly by: DecidedBy;
  readonly cached?: boolean;
  readonly findings?: readonly FindingReport[];
  readonly reason?: Reason;
  readonly sentence: string;
  readonly source: Source;
  readonly state: State;
};

/** Builds a `ClauseReport` with its derived slug id. */
export function buildClause({ by, cached = false, findings = [], reason, sentence, source, state }: BuildClauseInput): ClauseReport {
  const id = deriveSlug({ sentence });
  const base: ClauseReport = { by, cached, findings, id, sentence, source, state };

  if (reason !== undefined) {
    return { ...base, reason };
  }

  return base;
}
