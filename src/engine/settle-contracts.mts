/** Settling selected contracts into `ContractReport[]` and cacheable `VerdictLine[]`. */
import { Effect, Option, Result } from 'effect';
import type { Clause, Contract, ContractProblem, ProjectInventory, Reason, State } from '../contracts/index.mts';
import type { ClauseReport, ContractReport } from '../report/index.mts';
import { buildDecisionKey } from './build-decision-key.mts';
import { buildFindingReports, type ClauseEvent } from './build-finding-reports.mts';
import { buildUnverifiedClause } from './build-unverified-clause.mts';
import type { ProjectContext } from './context/index.mts';
import { type ClauseStanding, listStandings, type Standing } from './list-standings.mts';
import { findVerdict, type VerdictLine, type Verdicts } from './verdicts/index.mts';

const SETTLE_CONCURRENCY = 4;

/** Re-export of the narrowed clause protocol event. */
export type { ClauseEvent } from './build-finding-reports.mts';

/** One clause decision collected during a job, plus whether it remains eligible for caching. */
export type Decision = Readonly<{ event: ClauseEvent; isCacheable: boolean }>;

/** What to report for a ready clause that was neither decided nor cached. */
export type MissingPolicy =
  | Readonly<{ kind: 'omit' }>
  | Readonly<{ kind: 'unverified'; reason: Reason }>;

/** Settled contract reports and new verdicts eligible for caching. */
export type SettledContracts = Readonly<{
  contracts: readonly ContractReport[];
  lines: readonly VerdictLine[];
}>;

/** Input of `settleContracts`. */
type SettleContractsInput = Readonly<{
  context: ProjectContext;
  decisions: ReadonlyMap<string, Decision>;
  loaded: ProjectInventory;
  missing: MissingPolicy;
  names: ReadonlySet<string>;
  verdicts: Verdicts;
}>;

type BuildCachedInput = Readonly<{ clause: Clause; line: VerdictLine }>;
type BuildDecidedInput = Readonly<{ clause: Clause; contract: Contract; event: ClauseEvent }>;

type BuildKnownInput = Readonly<{
  clause: Clause;
  contract: string;
  missing: MissingPolicy;
  standing: Standing;
  verdicts: Verdicts;
}>;

type BuildReadyFallbackInput = Readonly<{
  clause: Clause;
  contract: string;
  key: string;
  missing: MissingPolicy;
  verdicts: Verdicts;
}>;

type BuildVerdictLineInput = Readonly<{ contract: string; key: string; report: ClauseReport }>;
type AttachKindInput = Readonly<{ base: ContractReport; contract: Contract }>;
type BuildContractReportInput = Readonly<{ clauses: readonly ClauseReport[]; contract: Contract }>;
type DecideStateInput = Readonly<{ clause: Clause; event: ClauseEvent }>;
type StateOutcome = Readonly<{ reason?: Reason; state: State }>;

type BuildDecidedOutcomeInput = Readonly<{
  clause: Clause;
  contract: Contract;
  decision: Decision;
  standing: Standing;
}>;

type SettleOneContractInput = Readonly<{
  context: ProjectContext;
  contract: Contract;
  decisions: ReadonlyMap<string, Decision>;
  missing: MissingPolicy;
  verdicts: Verdicts;
}>;

type SettleOneClauseInput = Readonly<{
  contract: Contract;
  decisions: ReadonlyMap<string, Decision>;
  entry: ClauseStanding;
  missing: MissingPolicy;
  verdicts: Verdicts;
}>;

type SettledOne = Readonly<{ contract: ContractReport; lines: readonly VerdictLine[] }>;
type SettledClause = Readonly<{ clause: Option.Option<ClauseReport>; line: Option.Option<VerdictLine> }>;
type CollectOutcomesInput = Readonly<{ outcomes: readonly Result.Result<SettledOne, ContractProblem>[] }>;

function buildCachedReport({ clause, line }: BuildCachedInput): ClauseReport {
  const base: ClauseReport = {
    by: line.by,
    cached: true,
    findings: line.findings,
    id: clause.id,
    sentence: clause.sentence,
    source: clause.source,
    state: line.state,
  };

  if (line.reason === null) {
    return base;
  }

  return { ...base, reason: line.reason };
}

function decideState({ clause, event }: DecideStateInput): StateOutcome {
  if (event.state === 'violated' && clause.source.type === 'observed') {
    return { reason: 'behavior_changed', state: 'unverified' };
  }

  if (event.state === 'unverified') {
    return { reason: event.reason ?? 'keeper_error', state: 'unverified' };
  }

  return { state: event.state };
}

function buildDecidedReport({ clause, contract, event }: BuildDecidedInput): ClauseReport {
  const outcome = decideState({ clause, event });
  const findings = buildFindingReports({ directory: contract.dir, event });

  const base: ClauseReport = {
    by: event.by,
    cached: false,
    findings,
    id: clause.id,
    sentence: clause.sentence,
    source: clause.source,
    state: outcome.state,
  };

  if (outcome.reason === undefined) {
    return base;
  }

  return { ...base, reason: outcome.reason };
}

function buildReadyFallback({ clause, contract, key, missing, verdicts }: BuildReadyFallbackInput): Option.Option<ClauseReport> {
  const cached = findVerdict({ clause: clause.id, contract, key, verdicts });

  if (Option.isSome(cached)) {
    const report = buildCachedReport({ clause, line: cached.value });

    return Option.some(report);
  }

  if (missing.kind === 'omit') {
    return Option.none();
  }

  const missingReport = buildUnverifiedClause({ clause, reason: missing.reason });

  return Option.some(missingReport);
}

function buildKnownReport({ clause, contract, missing, standing, verdicts }: BuildKnownInput): Option.Option<ClauseReport> {
  if (standing.kind === 'unverified') {
    const unverified = buildUnverifiedClause({ clause, reason: standing.reason });

    return Option.some(unverified);
  }

  return buildReadyFallback({ clause, contract, key: standing.key, missing, verdicts });
}

function buildVerdictLine({ contract, key, report }: BuildVerdictLineInput): VerdictLine {
  return {
    by: report.by,
    clause: report.id,
    contract,
    findings: report.findings,
    key,
    reason: report.reason ?? null,
    state: report.state,
  };
}

function attachKind({ base, contract }: AttachKindInput): ContractReport {
  if (contract.kind === null) {
    return base;
  }

  return { ...base, kind: contract.kind };
}

function buildContractReport({ clauses, contract }: BuildContractReportInput): ContractReport {
  const base: ContractReport = { clauses, dir: contract.dir, name: contract.name };
  const withKind = attachKind({ base, contract });

  if (contract.pack === null) {
    return withKind;
  }

  return { ...withKind, pack: contract.pack };
}

function buildDecidedOutcome({ clause, contract, decision, standing }: BuildDecidedOutcomeInput): SettledClause {
  const report = buildDecidedReport({ clause, contract, event: decision.event });
  const clauseOption = Option.some(report);

  if (decision.isCacheable && standing.kind === 'ready') {
    const line = buildVerdictLine({ contract: contract.name, key: standing.key, report });

    return { clause: clauseOption, line: Option.some(line) };
  }

  return { clause: clauseOption, line: Option.none() };
}

function settleOneClause({ contract, decisions, entry, missing, verdicts }: SettleOneClauseInput): SettledClause {
  const { clause, standing } = entry;
  const decisionKey = buildDecisionKey({ clause: clause.id, contract: contract.name });
  const decision = decisions.get(decisionKey);

  if (decision === undefined) {
    const known = buildKnownReport({ clause, contract: contract.name, missing, standing, verdicts });

    return { clause: known, line: Option.none() };
  }

  return buildDecidedOutcome({ clause, contract, decision, standing });
}

async function settleOneContract({
  context,
  contract,
  decisions,
  missing,
  verdicts,
}: SettleOneContractInput): Promise<Result.Result<SettledOne, ContractProblem>> {
  const standingsResult = await listStandings({
    contract,
    models: context.settings.models,
    root: context.project.root,
  });

  if (Result.isFailure(standingsResult)) {
    return Result.fail(standingsResult.failure);
  }

  const results = standingsResult.success.map((entry) =>
    settleOneClause({ contract, decisions, entry, missing, verdicts }),
  );

  const clauses = results.flatMap((item) => Option.toArray(item.clause));
  const lines = results.flatMap((item) => Option.toArray(item.line));
  const built = buildContractReport({ clauses, contract });

  return Result.succeed({ contract: built, lines });
}

function collectSettledOutcomes({ outcomes }: CollectOutcomesInput): Result.Result<SettledContracts, ContractProblem> {
  const contracts: ContractReport[] = [];
  const lines: VerdictLine[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    contracts.push(outcome.success.contract);
    lines.push(...outcome.success.lines);
  }

  return Result.succeed({ contracts, lines });
}

/**
 * Settles every contract in `loaded` whose name is in `names`, preserving canonical contract order and document
 * clause order.
 */
export async function settleContracts({
  context,
  decisions,
  loaded,
  missing,
  names,
  verdicts,
}: SettleContractsInput): Promise<Result.Result<SettledContracts, ContractProblem>> {
  const selected = loaded.contracts.filter((contract) => names.has(contract.name));

  const work = Effect.forEach(
    selected,
    (contract) => Effect.promise(async () => await settleOneContract({ context, contract, decisions, missing, verdicts })),
    { concurrency: SETTLE_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return collectSettledOutcomes({ outcomes });
}
