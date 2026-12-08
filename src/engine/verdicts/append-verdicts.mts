/** Appending decided (`holds` or `violated`) verdicts to `.tenet/verdicts.jsonl`. */
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { buildIoProblem, type ContractProblem, type State } from '../../contracts/index.mts';
import type { VerdictLine } from './types.mts';

/** States eligible for caching in `verdicts.jsonl`. */
const CACHED_STATES: ReadonlySet<State> = new Set(['holds', 'violated']);

/** Input of `appendVerdicts`. */
type AppendVerdictsInput = Readonly<{ lines: readonly VerdictLine[]; path: string; shown: string }>;

type FormatLineInput = Readonly<{ line: VerdictLine }>;
type WritePayloadInput = Readonly<{ path: string; payload: string; shown: string }>;

function formatVerdictLine({ line }: FormatLineInput): string {
  const ordered = {
    by: line.by,
    clause: line.clause,
    contract: line.contract,
    findings: line.findings,
    key: line.key,
    reason: line.reason,
    state: line.state,
  };

  return JSON.stringify(ordered);
}

async function writePayload({ path, payload, shown }: WritePayloadInput): Promise<Result.Result<void, ContractProblem>> {
  async function saveLines(): Promise<void> {
    const parent = dirname(path);

    await mkdir(parent, { recursive: true });
    await appendFile(path, payload, 'utf-8');
  }

  const settled = await settle({ run: saveLines });

  if (Result.isFailure(settled)) {
    const problem = buildIoProblem({ error: settled.failure, path: shown });

    return Result.fail(problem);
  }

  return Result.void;
}

/** Appends decided (`holds` or `violated`) verdicts to `verdicts.jsonl`. Writes nothing when none qualify. */
export async function appendVerdicts({
  lines,
  path,
  shown,
}: AppendVerdictsInput): Promise<Result.Result<void, ContractProblem>> {
  const kept = lines.filter((line) => CACHED_STATES.has(line.state));

  if (kept.length === 0) {
    return Result.void;
  }

  const serialized = kept.map((line) => formatVerdictLine({ line }));
  const payload = `${serialized.join('\n')}\n`;

  return await writePayload({ path, payload, shown });
}
