/** Finding cached `violated` clauses for `tenet fix` matching an optional contract or path target. */
import { Effect, Option, Result } from 'effect';
import type { Contract, Finding } from '../../contracts/index.mts';
import type { Payloads } from '../../protocol/index.mts';
import type { Failure, FindingReport } from '../../report/index.mts';
import { readProjectVerdicts } from '../close/index.mts';
import type { ProjectContext } from '../context/index.mts';
import { hasGovernedFileUnderTargets, readTargets, type Targets } from '../selection/index.mts';
import { findVerdict, type Verdicts } from '../verdicts/index.mts';
import { readContractStandings } from './read-contract-standings.mts';

const FIX_CONCURRENCY = 4;

/** One violated clause target passed in a `fix` job request. */
export type FixTarget = Payloads['fix']['targets'][number];

/** Input of `findViolatedTargets`. */
type FindViolatedInput = Readonly<{ context: ProjectContext; target?: string }>;

type StripFindingInput = Readonly<{ report: FindingReport }>;
type FindContractViolatedInput = Readonly<{ context: ProjectContext; contract: Contract; verdicts: Verdicts }>;
type CollectFixesInput = Readonly<{ outcomes: readonly Result.Result<readonly FixTarget[], Failure>[] }>;
type FilterMatchingInput = Readonly<{ context: ProjectContext; read: Targets; targetList: readonly string[] }>;

function stripFindingReport({ report }: StripFindingInput): Finding {
  const { found_by: _foundBy, output: _output, ...finding } = report;

  return finding;
}

async function findContractViolations({
  context,
  contract,
  verdicts,
}: FindContractViolatedInput): Promise<Result.Result<readonly FixTarget[], Failure>> {
  const standingsResult = await readContractStandings({ context, contract });

  if (Result.isFailure(standingsResult)) {
    return Result.fail(standingsResult.failure);
  }

  const fixes = standingsResult.success.flatMap(({ clause, standing }): readonly FixTarget[] => {
    if (standing.kind !== 'ready') {
      return [];
    }

    const cached = findVerdict({ clause: clause.id, contract: contract.name, key: standing.key, verdicts });

    if (Option.isNone(cached) || cached.value.state !== 'violated') {
      return [];
    }

    const findings = cached.value.findings.map((found) => stripFindingReport({ report: found }));

    return [{ clause: clause.id, contract: contract.name, findings }];
  });

  return Result.succeed(fixes);
}

function collectFixTargets({ outcomes }: CollectFixesInput): Result.Result<readonly FixTarget[], Failure> {
  const fixes: FixTarget[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    fixes.push(...outcome.success);
  }

  return Result.succeed(fixes);
}

type OptionalTargetInput = Readonly<{ target: Option.Option<string> }>;

type ScanMatchingInput = Readonly<{
  context: ProjectContext;
  matching: readonly Contract[];
  verdicts: Verdicts;
}>;

function listOptionalTarget({ target }: OptionalTargetInput): readonly string[] {
  if (Option.isNone(target)) {
    return [];
  }

  return [target.value];
}

async function scanMatchingContracts({
  context,
  matching,
  verdicts,
}: ScanMatchingInput): Promise<Result.Result<readonly FixTarget[], Failure>> {
  const work = Effect.forEach(
    matching,
    (contract) => Effect.promise(async () => await findContractViolations({ context, contract, verdicts })),
    { concurrency: FIX_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return collectFixTargets({ outcomes });
}

function filterMatchingContracts({ context, read, targetList }: FilterMatchingInput): readonly Contract[] {
  return context.loaded.contracts.filter(
    (contract) =>
      targetList.length === 0 || read.names.has(contract.name) || hasGovernedFileUnderTargets({ contract, targets: read }),
  );
}

/** Finds all clauses of `target` (or every contract) whose current cached verdict is `violated`. */
export async function findViolatedTargets({
  context,
  target,
}: FindViolatedInput): Promise<Result.Result<readonly FixTarget[], Failure>> {
  const targetOption = Option.fromUndefinedOr(target);
  const targetList = listOptionalTarget({ target: targetOption });
  const parsed = await readTargets({ context, loaded: context.loaded, targets: targetList });

  if (Result.isFailure(parsed)) {
    return Result.fail(parsed.failure);
  }

  const verdictsResult = await readProjectVerdicts({ context });

  if (Result.isFailure(verdictsResult)) {
    return Result.fail(verdictsResult.failure);
  }

  const matching = filterMatchingContracts({ context, read: parsed.success, targetList });

  return await scanMatchingContracts({ context, matching, verdicts: verdictsResult.success });
}
