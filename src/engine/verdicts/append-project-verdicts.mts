/** Persisting cacheable verdicts for a project context into `<state>/verdicts.jsonl`. */
import { Result } from 'effect';
import { buildVerdictsPath } from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import { type ProjectContext, showStateDirectory } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import { appendVerdicts } from './append-verdicts.mts';
import type { VerdictLine } from './types.mts';

/** Input of `appendProjectVerdicts`. */
type AppendProjectVerdictsInput = Readonly<{
  context: ProjectContext;
  lines: readonly VerdictLine[];
}>;

/** Appends cacheable verdicts into `<state>/verdicts.jsonl` and maps any I/O problem to a `Failure`. */
export async function appendProjectVerdicts({
  context,
  lines,
}: AppendProjectVerdictsInput): Promise<Result.Result<void, Failure>> {
  const path = buildVerdictsPath({ state: context.project.state });
  const stateDir = showStateDirectory({ context });
  const shown = `${stateDir}/verdicts.jsonl`;
  const appended = await appendVerdicts({ lines, path, shown });

  return Result.mapError(appended, (problem) => buildDocumentFailure({ problem }));
}
