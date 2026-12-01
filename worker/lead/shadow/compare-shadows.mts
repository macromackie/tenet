import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Clause, Contract, Isolated, RunIsolated } from '../../protocol/index.mts';
import { checkShadowPiece } from './check-shadow-piece.mts';
import { compareRows } from './compare-rows.mts';
import { DEFAULT_SEED, MIN_CLEAN_VERSIONS } from './constants.mts';
import { parseHarnessOutput, type HarnessReport } from './parse-harness-output.mts';
import { runHarness } from './run-harness.mts';
import type { ShadowComparison, ShadowExtension, ShadowPiece, ShadowVersion } from './types.mts';
import { writeScratch } from './write-scratch.mts';

/**
 * Input of `compareShadows`. `seed` feeds every input generator, so equal inputs give equal runs. `clause` is the
 * clause the shadow candidates are reported against, because a disagreement names no clause of its own.
 */
type CompareShadowsInput = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly piece: ShadowPiece;
  readonly root: string;
  readonly runIsolated: RunIsolated;
  readonly seed?: number;
  readonly versions: readonly ShadowVersion[];
};

type RunComparisonInput = Omit<CompareShadowsInput, 'clause' | 'contract' | 'seed'> & { readonly extension: ShadowExtension; readonly seed: number };

/** Writes the scratch folder, runs the harness and reads its lines. Any throw on the way becomes a reason. */
async function runComparison({ extension, piece, root, runIsolated, seed, versions }: RunComparisonInput): Promise<Result.Result<HarnessReport, string>> {
  async function runAll(): Promise<Isolated> {
    const directory = await writeScratch({ extension, piece, seed, versions });

    return await runHarness({ directory, piece, root, runIsolated });
  }

  const ran = await settle({ run: runAll });
  const isolated = Result.mapError(ran, (error) => error.message);

  return Result.flatMap(isolated, (success) => parseHarnessOutput({ isolated: success }));
}

/**
 * Runs the clean versions against the original in the sandbox on the inputs they generated, and returns the inputs
 * where the clean versions agree and the original differs as `shadow` candidates. A harness that crashes or times out
 * yields no candidates and a reason. It never throws.
 */
export async function compareShadows({ clause, contract, piece, root, runIsolated, seed = DEFAULT_SEED, versions }: CompareShadowsInput): Promise<ShadowComparison> {
  const checked = checkShadowPiece({ piece });

  if (Result.isFailure(checked)) {
    return checked.failure;
  }

  if (versions.length < MIN_CLEAN_VERSIONS) {
    return { kind: 'failed', reason: `${String(versions.length)} clean versions were written, and at least ${String(MIN_CLEAN_VERSIONS)} are needed` };
  }

  const report = await runComparison({ extension: checked.success, piece, root, runIsolated, seed, versions });

  if (Result.isFailure(report)) {
    return { kind: 'failed', reason: report.failure };
  }

  return compareRows({ clause, contract, piece, report: report.success });
}
