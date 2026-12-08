/** Aggregating project contracts into home-screen map `Piece[]` rows, unexamined counts, and violated names. */
import { Effect, Option, Result } from 'effect';
import type { Clause, Contract, Kind, Reason, State } from '../../contracts/index.mts';
import type { Failure, Piece, PieceKind } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import type { ClauseStanding, Standing } from '../list-standings.mts';
import { findVerdict, type Verdicts } from '../verdicts/index.mts';
import { readContractStandings } from './read-contract-standings.mts';

const EXAM_REASONS: ReadonlySet<Reason> = new Set(['exam_failed', 'receipt_stale']);
const HOME_CONCURRENCY = 4;

/** Aggregated home-screen map data for all contracts in a project. */
export type HomeRows = Readonly<{
  pieces: readonly Piece[];
  unexamined: number;
  violated: readonly string[];
}>;

/** Input of `measureHomeRows`. */
type MeasureHomeRowsInput = Readonly<{
  context: ProjectContext;
  verdicts: Verdicts;
}>;

type NeedsExamInput = Readonly<{ clause: Clause; standing: Standing }>;
type ContractOnlyInput = Readonly<{ contract: Contract }>;
type KindsInput = Readonly<{ kinds: readonly Kind[] }>;
type RowStats = Readonly<{ holds: number; kinds: readonly Kind[]; unverified: number; violated: number }>;
type RowPieceInput = Readonly<{ path: string; row: RowStats }>;
type ClauseStateInput = Readonly<{ clauseId: string; contractName: string; standing: Standing; verdicts: Verdicts }>;
type ExtractTopsInput = Readonly<{ governed: readonly string[] }>;

type ContractSummary = Readonly<{
  holds: number;
  kind?: Kind;
  rowPath: string;
  unexamined: number;
  unverified: number;
  violated: number;
  violatedContract?: string;
}>;

type MeasureContractInput = Readonly<{ context: ProjectContext; contract: Contract; verdicts: Verdicts }>;
type BuildSummaryInput = Readonly<{ contract: Contract; standings: readonly ClauseStanding[]; verdicts: Verdicts }>;
type SummariesInput = Readonly<{ summaries: readonly ContractSummary[] }>;
type OutcomesInput = Readonly<{ outcomes: readonly Result.Result<ContractSummary, Failure>[] }>;

function isNeedingExam({ clause, standing }: NeedsExamInput): boolean {
  if (standing.kind !== 'unverified') {
    return false;
  }

  if (standing.reason === 'not_examined') {
    return clause.source.type !== 'pack';
  }

  return EXAM_REASONS.has(standing.reason);
}

function extractTopFolders({ governed }: ExtractTopsInput): Option.Option<readonly string[]> {
  const tops: string[] = [];

  for (const file of governed) {
    const slash = file.indexOf('/');

    if (slash === -1) {
      return Option.none();
    }

    const segment = file.slice(0, slash);

    tops.push(segment);
  }

  return Option.some(tops);
}

function findRowPath({ contract }: ContractOnlyInput): string {
  if (contract.scope.length > 0) {
    return `${contract.scope}/`;
  }

  const tops = extractTopFolders({ governed: contract.governed });

  if (Option.isSome(tops) && tops.value[0] !== undefined && tops.value.every((top) => top === tops.value[0])) {
    return `${tops.value[0]}/`;
  }

  return './';
}

function resolveRowKind({ kinds }: KindsInput): PieceKind {
  const uniqueKinds = new Set(kinds);
  const sorted = [...uniqueKinds].toSorted();

  if (sorted.length > 1) {
    return 'mixed';
  }

  const first = sorted[0];

  if (first !== undefined) {
    return first;
  }

  return 'package';
}

function buildRowPiece({ path, row }: RowPieceInput): Piece {
  const kind = resolveRowKind({ kinds: row.kinds });

  return {
    holds: row.holds,
    kind,
    path,
    split: [],
    unverified: row.unverified,
    violated: row.violated,
  };
}

function readClauseState({ clauseId, contractName, standing, verdicts }: ClauseStateInput): Option.Option<State> {
  if (standing.kind === 'unverified') {
    return Option.some('unverified');
  }

  const cached = findVerdict({ clause: clauseId, contract: contractName, key: standing.key, verdicts });

  return Option.map(cached, (line) => line.state);
}

type AttachKindInput = Readonly<{ base: ContractSummary; contract: Contract }>;
type AttachContractOptionalsInput = Readonly<{ base: ContractSummary; contract: Contract; violated: number }>;
type AppendKindInput = Readonly<{ kind: Option.Option<Kind>; kinds: readonly Kind[] }>;
type MergeRowStatsInput = Readonly<{ current: Option.Option<RowStats>; summary: ContractSummary }>;
type BuildRowEntryInput = Readonly<{ path: string; rows: ReadonlyMap<string, RowStats> }>;

function attachContractKind({ base, contract }: AttachKindInput): ContractSummary {
  if (contract.kind === null) {
    return base;
  }

  return { ...base, kind: contract.kind };
}

function attachContractOptionals({ base, contract, violated }: AttachContractOptionalsInput): ContractSummary {
  const withKind = attachContractKind({ base, contract });

  if (violated === 0) {
    return withKind;
  }

  return { ...withKind, violatedContract: contract.name };
}

function buildContractSummary({ contract, standings, verdicts }: BuildSummaryInput): ContractSummary {
  const unexamined = standings.filter(({ clause, standing }) => isNeedingExam({ clause, standing })).length;

  const states = standings.flatMap(({ clause, standing }) => {
    const state = readClauseState({ clauseId: clause.id, contractName: contract.name, standing, verdicts });

    return Option.toArray(state);
  });

  const holds = states.filter((state) => state === 'holds').length;
  const violated = states.filter((state) => state === 'violated').length;
  const unverified = states.filter((state) => state === 'unverified').length;
  const rowPath = findRowPath({ contract });
  const base: ContractSummary = { holds, rowPath, unexamined, unverified, violated };

  return attachContractOptionals({ base, contract, violated });
}

async function measureOneContract({
  context,
  contract,
  verdicts,
}: MeasureContractInput): Promise<Result.Result<ContractSummary, Failure>> {
  const standingsResult = await readContractStandings({ context, contract });

  if (Result.isFailure(standingsResult)) {
    return Result.fail(standingsResult.failure);
  }

  const summary = buildContractSummary({ contract, standings: standingsResult.success, verdicts });

  return Result.succeed(summary);
}

function createEmptyRowStats(): RowStats {
  return { holds: 0, kinds: [], unverified: 0, violated: 0 };
}

function appendKind({ kind, kinds }: AppendKindInput): readonly Kind[] {
  if (Option.isNone(kind)) {
    return kinds;
  }

  return [...kinds, kind.value];
}

function mergeRowStats({ current, summary }: MergeRowStatsInput): RowStats {
  const base = Option.getOrElse(current, () => createEmptyRowStats());
  const kindOption = Option.fromUndefinedOr(summary.kind);
  const kinds = appendKind({ kind: kindOption, kinds: base.kinds });

  return {
    holds: base.holds + summary.holds,
    kinds,
    unverified: base.unverified + summary.unverified,
    violated: base.violated + summary.violated,
  };
}

function buildRowMap({ summaries }: SummariesInput): ReadonlyMap<string, RowStats> {
  const rows = new Map<string, RowStats>();

  for (const summary of summaries) {
    const existing = rows.get(summary.rowPath);
    const current = Option.fromUndefinedOr(existing);
    const merged = mergeRowStats({ current, summary });

    rows.set(summary.rowPath, merged);
  }

  return rows;
}

function collectTotals({ summaries }: SummariesInput): Readonly<{ unexamined: number; violated: readonly string[] }> {
  let unexamined = 0;
  const violatedNames: string[] = [];

  for (const summary of summaries) {
    unexamined += summary.unexamined;

    if (summary.violatedContract !== undefined) {
      violatedNames.push(summary.violatedContract);
    }
  }

  return { unexamined, violated: [...new Set(violatedNames)] };
}

function buildRowEntry({ path, rows }: BuildRowEntryInput): readonly Piece[] {
  const row = rows.get(path);

  if (row === undefined) {
    return [];
  }

  return [buildRowPiece({ path, row })];
}

function aggregateRows({ summaries }: SummariesInput): HomeRows {
  const rows = buildRowMap({ summaries });
  const pieces = [...rows.keys()].toSorted().flatMap((path) => buildRowEntry({ path, rows }));
  const totals = collectTotals({ summaries });

  return { pieces, unexamined: totals.unexamined, violated: totals.violated };
}

function collectSummaries({ outcomes }: OutcomesInput): Result.Result<HomeRows, Failure> {
  const summaries: ContractSummary[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    summaries.push(outcome.success);
  }

  const aggregated = aggregateRows({ summaries });

  return Result.succeed(aggregated);
}

/** Measures every contract into sorted map `Piece[]` rows, unexamined clause count, and violated contract names. */
export async function measureHomeRows({ context, verdicts }: MeasureHomeRowsInput): Promise<Result.Result<HomeRows, Failure>> {
  const work = Effect.forEach(
    context.loaded.contracts,
    (contract) => Effect.promise(async () => await measureOneContract({ context, contract, verdicts })),
    { concurrency: HOME_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return collectSummaries({ outcomes });
}
