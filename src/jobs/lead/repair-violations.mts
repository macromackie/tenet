/** The work of `fix`: repair the violated clauses the payload names with patches every affected keeper accepts. */
import { Option, Result } from 'effect';
import type { FixReport, FixTarget } from '../../lead/index.mts';
import type { Contract, Emit, JobError, Request } from '../../protocol/index.mts';
import { listProjectFiles } from './list-project-files.mts';
import { listRunContracts } from './list-run-contracts.mts';
import type { LeadWorkInput } from './open-lead-job.mts';
import { repairTargets } from './repair-targets.mts';

/** Input of `repairViolations`. */
type RepairViolationsInput = LeadWorkInput & { readonly request: Request<'fix'> };

/** Input of `readTargets`. */
type ReadTargetsInput = { readonly contracts: readonly Contract[]; readonly request: Request<'fix'> };

/** The payload's targets as fix targets, or the `bad_request` of one that names a contract or clause the request lacks. */
function readTargets({ contracts, request }: ReadTargetsInput): Result.Result<readonly FixTarget[], JobError> {
  const targets: FixTarget[] = [];

  for (const { clause, contract, findings } of request.payload.targets) {
    const found = contracts.find((each) => each.name === contract);
    const named = found?.clauses.find((each) => each.id === clause);

    if (found === undefined || named === undefined) {
      const message = `the payload names an unknown clause ${JSON.stringify(clause)} of ${JSON.stringify(contract)}`;

      return Result.fail({ code: 'bad_request', message });
    }

    targets.push({ clause: named, contract: found, findings });
  }

  return Result.succeed(targets);
}

/** Input of `reportDropped`. */
type ReportDroppedInput = { readonly emit: Emit; readonly report: FixReport };

/** One `progress` event for each dropped fix, with its reason. */
function reportDropped({ emit, report }: ReportDroppedInput): void {
  for (const { reason, target } of report.dropped) {
    emit({ clause: target.clause.id, contract: target.contract.name, event: 'progress', text: `the fix was dropped: ${reason}` });
  }
}

/**
 * Fixes the targets in turn with the lead, each patch kept only when every affected keeper finds its contract
 * holding and the fixed suite passes. The fixed contracts get keepers too. Each kept fix is one `patch` event, and
 * each dropped one a `progress` event with its reason.
 */
export async function repairViolations({ home, models, ports, request }: RepairViolationsInput): Promise<Option.Option<JobError>> {
  const read = readTargets({ contracts: request.contracts, request });

  if (Result.isFailure(read)) {
    return Option.some(read.failure);
  }

  const files = await listProjectFiles({ root: ports.root, stateDirectory: ports.stateDirectory });
  const contracts = await listRunContracts({ contracts: request.contracts, files, home, ports });
  const assigned = models.assignKeepers({ contracts });
  const report = await repairTargets({ contracts, models: assigned, ports, targets: read.success });

  reportDropped({ emit: ports.emit, report });

  return Option.none();
}
