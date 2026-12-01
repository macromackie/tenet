import { Option, Result, Schema } from 'effect';
import type { Isolated } from '../../protocol/index.mts';
import { trimOutput } from '../find/index.mts';
import { LINE_PREFIX } from './constants.mts';
import { DoneLine, HarnessLine, InputLine } from './harness-lines.mts';

/** Input of `parseHarnessOutput`. */
type ParseHarnessOutputInput = { readonly isolated: Isolated };

/** The harness's input lines and its last line. */
export type HarnessReport = { readonly done: DoneLine; readonly rows: readonly InputLine[] };

const HarnessJson = Schema.fromJsonString(HarnessLine);
const decodeLine = Schema.decodeUnknownResult(HarnessJson, { onExcessProperty: 'error' });
const isDone = Schema.is(DoneLine);
const isInput = Schema.is(InputLine);

/** Input of `readEndingFailure`: the harness run, as for `parseHarnessOutput`. */
type ReadEndingFailureInput = ParseHarnessOutputInput;

/** Why a harness run gave no report, when it ended badly. */
function readEndingFailure({ isolated }: ReadEndingFailureInput): Option.Option<string> {
  if (isolated.ended !== 'exit' || isolated.exit !== 0) {
    const tail = trimOutput({ text: isolated.output });

    const exit = JSON.stringify(isolated.exit);

    return Option.some(`the harness ended by ${isolated.ended} with exit ${exit}: ${tail}`);
  }

  if (isolated.truncated) {
    return Option.some('the harness printed more than its output cap, so some inputs were lost');
  }

  return Option.none();
}

/** Decodes every line the harness printed after its prefix. */
function decodeLines(output: string): Result.Result<readonly (DoneLine | InputLine)[], string> {
  const texts = output.split('\n').filter((line) => line.startsWith(LINE_PREFIX));
  const bodies = texts.map((line) => line.slice(LINE_PREFIX.length));
  const decoded = bodies.map((body) => decodeLine(body));
  const lines = Result.all(decoded);

  return Result.mapError(lines, (error) => `the harness printed a line that does not decode: ${error.message}`);
}

/** Splits decoded lines into input rows and the last line, which must be the done line. */
function readReport(lines: readonly (DoneLine | InputLine)[]): Result.Result<HarnessReport, string> {
  const last = lines.at(-1);

  if (!isDone(last)) {
    return Result.fail('the harness did not print its last line');
  }

  const rows = lines.filter((line) => isInput(line));

  return Result.succeed({ done: last, rows });
}

/** Reads the harness's lines. A crash, a timeout, a cut output, a bad line or a missing last line is a failure with its reason. */
export function parseHarnessOutput({ isolated }: ParseHarnessOutputInput): Result.Result<HarnessReport, string> {
  const ending = readEndingFailure({ isolated });

  if (Option.isSome(ending)) {
    return Result.fail(ending.value);
  }

  const lines = decodeLines(isolated.output);

  return Result.flatMap(lines, (decoded) => readReport(decoded));
}
