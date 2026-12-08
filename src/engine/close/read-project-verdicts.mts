/** Reading the project's verdict cache from `<state>/verdicts.jsonl`. */
import { Result } from 'effect';
import { buildVerdictsPath } from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import { type ProjectContext, showStateDirectory } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import { readVerdicts, type Verdicts } from '../verdicts/index.mts';

/** Input of `readProjectVerdicts`. */
type ReadProjectVerdictsInput = Readonly<{ context: ProjectContext }>;

/** Reads the project's verdict cache from `<state>/verdicts.jsonl`. */
export async function readProjectVerdicts({
  context,
}: ReadProjectVerdictsInput): Promise<Result.Result<Verdicts, Failure>> {
  const path = buildVerdictsPath({ state: context.project.state });
  const stateDir = showStateDirectory({ context });
  const shown = `${stateDir}/verdicts.jsonl`;
  const read = await readVerdicts({ path, shown });

  return Result.mapError(read, (problem) => buildDocumentFailure({ problem }));
}
