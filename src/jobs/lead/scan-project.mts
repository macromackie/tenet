/** The work of `scan`: sort the code into pieces, draft a contract for each new piece, then examine and check. */
import { Option, Result } from 'effect';
import { composeContracts } from '../../lead/index.mts';
import { type Contract, isPackOwned, type JobError, type Request } from '../../protocol/index.mts';
import { type Ports, readFailureError } from '../ports/index.mts';
import { isUnderPaths } from './is-under-paths.mts';
import { listRunContracts } from './list-run-contracts.mts';
import type { LeadWorkInput } from './open-lead-job.mts';
import { repairThenExamine } from './repair-then-examine.mts';
import { sortNamedPaths } from './sort-named-paths.mts';

/** Input of `scanProject`. */
type ScanProjectInput = LeadWorkInput & { readonly request: Request<'scan'> };

/** Input of `assignScanKeepers`. `created` are the contracts this scan drafted. */
type AssignScanKeepersInput = Omit<ScanProjectInput, 'lead'> & { readonly created: readonly Contract[] };

/** The job's ports with a keeper for every contract of the scan, on disk, drafted and fixed. */
async function assignScanKeepers({ created, home, models, ports, request }: AssignScanKeepersInput): Promise<Ports> {
  const contracts = await listRunContracts({ contracts: [...request.contracts, ...created], files: request.payload.files, home, ports });
  const assigned = models.assignKeepers({ contracts });

  return { ...ports, models: Option.some(assigned) };
}

/**
 * Sorts the named paths into pieces, which emits a `piece` event each, exempt pieces first. Drafts a contract for
 * each piece no contract governs, leaves first, which emits a `create` change each. Then the listed checks of every
 * clause a current, passed exam settles by script run on today's code, and a check that cannot be trusted has its
 * clause's entry dropped. Every clause of those contracts and of the existing ones under the paths that has no exam is
 * examined with sharpening, told what failed, and decided on today's code. A pack contract that sync still owns is
 * never checked or examined here: its exam ships with the pack. The
 * fixed contracts get keepers but are never surveyed, examined or emitted, since the suite governs every file. A survey that fails ends the job; a draft that fails ends it after what was drafted is examined. A spent budget is neither: the job keeps what it finished and ends normally.
 */
export async function scanProject({ home, lead, models, ports, request }: ScanProjectInput): Promise<Option.Option<JobError>> {
  const sorted = await sortNamedPaths({ lead, ports, request });

  if (Result.isFailure(sorted)) {
    return Option.some(sorted.failure);
  }

  const drafted = await composeContracts({ ...lead, contracts: request.contracts, files: request.payload.files, home, order: sorted.success.order });
  const created = drafted.composed.map((composed) => composed.contract);
  const withKeepers = await assignScanKeepers({ created, home, models, ports, request });
  const named = request.contracts.filter((contract) => isUnderPaths({ contract, paths: request.payload.paths }) && !isPackOwned({ contract }));

  await repairThenExamine({ contracts: named, created, ports: withKeepers });

  return Option.filter(drafted.failure, (failed) => failed.kind !== 'budget').pipe(Option.map((failed) => readFailureError({ failure: failed })));
}
