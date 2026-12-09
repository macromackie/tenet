/** The survey that `scan` and `improve` start with. */
import { Option, Result } from 'effect';
import { type Sorted, sortPieces } from '../../lead/index.mts';
import type { JobError, Request } from '../../protocol/index.mts';
import { readFailureError } from '../ports/index.mts';
import { runTraced } from '../trace/index.mts';
import type { LeadWorkInput } from './open-lead-job.mts';

/** Input of `sortNamedPaths`. */
type SortNamedPathsInput = Omit<LeadWorkInput, 'home' | 'models'> & { readonly request: Request<'improve'> | Request<'scan'> };

/**
 * Sorts the paths the payload names into pieces, with the settings' exemptions and the contracts on disk, never the
 * fixed ones. Each piece is a `piece` event, exempt pieces first. A survey an agent failure stopped is the job's error,
 * except a spent budget: then the pieces sorted so far are the survey, and the job goes on with them.
 */
export async function sortNamedPaths({ lead, ports, request }: SortNamedPathsInput): Promise<Result.Result<Sorted, JobError>> {
  const { files, paths } = request.payload;
  const exempt = ports.settings.exempt ?? [];
  const includeMixed = (ports.settings.fixed?.reshape ?? 'off') === 'off';

  async function runSurvey(): Promise<Sorted> {
    return await sortPieces({ ...lead, contracts: request.contracts, exempt, files, includeMixed, paths, root: ports.root });
  }

  const sorted = await runTraced({
    name: 'survey',
    run: runSurvey,
  });

  const failure = Option.filter(sorted.failure, (failed) => failed.kind !== 'budget');

  if (Option.isSome(failure)) {
    const error = readFailureError({ failure: failure.value });

    return Result.fail(error);
  }

  return Result.succeed(sorted);
}
