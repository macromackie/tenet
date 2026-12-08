/** Loading one contract's clause standings mapped into engine `Failure` on document problems. */
import { Result } from 'effect';
import type { Contract } from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import { type ClauseStanding, listStandings } from '../list-standings.mts';

/** Input of `readContractStandings`. */
type ReadContractStandingsInput = Readonly<{
  context: ProjectContext;
  contract: Contract;
}>;

/** Computes `ClauseStanding[]` for `contract`, wrapping any `ContractProblem` into a document `Failure`. */
export async function readContractStandings({
  context,
  contract,
}: ReadContractStandingsInput): Promise<Result.Result<readonly ClauseStanding[], Failure>> {
  const standingsResult = await listStandings({
    contract,
    models: context.settings.models,
    root: context.project.root,
  });

  if (Result.isFailure(standingsResult)) {
    const failure = buildDocumentFailure({ problem: standingsResult.failure });

    return Result.fail(failure);
  }

  return Result.succeed(standingsResult.success);
}
