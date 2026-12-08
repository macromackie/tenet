/** Reading `.tenet/verdicts.jsonl` into an indexed `Verdicts` cache, skipping torn or malformed lines. */
import { readFile } from 'node:fs/promises';
import { Option, Result, Schema } from 'effect';
import { settle } from '../../cases/index.mts';
import { buildIoProblem, type ContractProblem, isNotFoundError } from '../../contracts/index.mts';
import { VerdictLine, type Verdicts } from './types.mts';

/** Input of `readVerdicts`. */
type ReadVerdictsInput = Readonly<{ path: string; shown: string }>;

type DecodeLineInput = Readonly<{ line: string }>;
type ParseLinesInput = Readonly<{ text: string }>;

const VerdictJsonSchema = Schema.fromJsonString(VerdictLine);
const decodeVerdictJson = Schema.decodeUnknownResult(VerdictJsonSchema, { errors: 'all', onExcessProperty: 'error' });

function decodeLine({ line }: DecodeLineInput): Option.Option<VerdictLine> {
  if (line.trim().length === 0) {
    return Option.none();
  }

  const decoded = decodeVerdictJson(line);

  if (Result.isFailure(decoded)) {
    return Option.none();
  }

  return Option.some(decoded.success);
}

function parseVerdictLines({ text }: ParseLinesInput): Verdicts {
  const lines = new Map<string, VerdictLine>();

  for (const raw of text.split(/\r?\n/v)) {
    const decoded = decodeLine({ line: raw });

    if (Option.isSome(decoded)) {
      lines.set(decoded.value.key, decoded.value);
    }
  }

  return { lines };
}

/** Reads `verdicts.jsonl`. A missing file is an empty cache; torn or undecodable lines are skipped. */
export async function readVerdicts({ path, shown }: ReadVerdictsInput): Promise<Result.Result<Verdicts, ContractProblem>> {
  async function readText(): Promise<string> {
    return await readFile(path, 'utf-8');
  }

  const settled = await settle({ run: readText });

  if (Result.isSuccess(settled)) {
    const verdicts = parseVerdictLines({ text: settled.success });

    return Result.succeed(verdicts);
  }

  if (isNotFoundError({ error: settled.failure })) {
    const lines = new Map<string, VerdictLine>();

    return Result.succeed({ lines });
  }

  const problem = buildIoProblem({ error: settled.failure, path: shown });

  return Result.fail(problem);
}
