import { Option, Result, Schema } from 'effect';
import type { Clause, Contract, Failure, Isolated } from '../../protocol/index.mts';
import { trimOutput, type FoundCandidate } from '../find/index.mts';
import { HARNESS_ARGV, LINE_PREFIX, MIN_CLEAN_VERSIONS } from './constants.mts';
import type { ShadowComparison, ShadowPiece } from './types.mts';

/** Input of `compareRows`. `clause` is the clause the shadow candidates are reported against. */
type CompareRowsInput = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly isolated: Isolated;
  readonly piece: ShadowPiece;
};

const OptionalOutput = Schema.OptionFromNullOr(Schema.String);
const Outputs = Schema.Array(OptionalOutput);
const InputLine = Schema.Struct({ input: Schema.String, outputs: Outputs });
const Loaded = Schema.Array(Schema.Boolean);
const DoneFlag = Schema.Literal(true);
const OriginalError = Schema.OptionFromNullOr(Schema.String);
const DoneLine = Schema.Struct({ done: DoneFlag, inputs: Schema.Int, loaded: Loaded, original: OriginalError });
const HarnessLine = Schema.Union([DoneLine, InputLine]);
const HarnessJson = Schema.fromJsonString(HarnessLine);
const decodeLine = Schema.decodeUnknownResult(HarnessJson, { onExcessProperty: 'error' });
const isDone = Schema.is(DoneLine);
const isInput = Schema.is(InputLine);

type InputLine = typeof InputLine.Type;
type DoneLine = typeof DoneLine.Type;
type HarnessReport = { readonly done: DoneLine; readonly rows: readonly InputLine[] };
type ReadEndingFailureInput = { readonly isolated: Isolated };
type RowInput = Omit<CompareRowsInput, 'isolated'> & { readonly row: InputLine };
type Disagreement = { readonly call: string; readonly row: InputLine };
type DescribeRowInput = Disagreement;
type ReadDisagreementInput = Pick<RowInput, 'piece' | 'row'>;
type BuildCandidateInput = Omit<RowInput, 'row'> & { readonly found: readonly Disagreement[] };

const MAX_LISTED_INPUTS = 5;
const NOT_LOADED = Option.none<string>();
const AGREEMENT_LABEL = 'clean rewrites agree with each other and disagree with the code';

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
function parseHarnessOutput({ isolated }: ReadEndingFailureInput): Result.Result<HarnessReport, string> {
  const ending = readEndingFailure({ isolated });

  if (Option.isSome(ending)) {
    return Result.fail(ending.value);
  }

  const lines = decodeLines(isolated.output);

  return Result.flatMap(lines, (decoded) => readReport(decoded));
}

/** One input as the second reader sees it: the call, then the original's output and each clean version's. */
function describeRow({ call, row }: DescribeRowInput): string {
  const [original = NOT_LOADED, ...clean] = row.outputs;
  const numbered = [...clean.entries()];
  const versions = numbered.map(([index, given]) => `clean version ${String(index + 1)}: ${Option.getOrElse(given, () => 'did not load')}`);

  return [`input: ${call}`, `original: ${Option.getOrElse(original, () => 'none')}`, ...versions].join('\n');
}

/** The candidate's failure: the harness argv, and the first inputs with each version's output, then how many more. */
function buildShadowFailure(found: readonly Disagreement[]): Failure {
  const listed = found.slice(0, MAX_LISTED_INPUTS).map((disagreement) => describeRow(disagreement));
  const more = found.length - listed.length;
  const lines = [...listed];

  if (more > 0) {
    const note = `and ${String(more)} more inputs like these`;

    lines.push(note);
  }

  return { by: 'check', output: lines.join('\n\n'), run: HARNESS_ARGV };
}

/** The outputs of the clean versions that loaded, without the original. */
function readCleanOutputs(row: InputLine): readonly string[] {
  const clean = row.outputs.slice(1);

  return clean.flatMap((output) => Option.toArray(output));
}

/** The disagreement of one input: when every clean version agrees, and the original says something else. */
function readDisagreement({ piece, row }: ReadDisagreementInput): Option.Option<Disagreement> {
  const [first = NOT_LOADED] = row.outputs;
  const [expected] = readCleanOutputs(row);

  if (Option.isNone(first) || expected === undefined || expected === first.value) {
    return Option.none();
  }

  const commandArguments = row.input.slice(1, -1);

  return Option.some({ call: `${piece.entry}(${commandArguments})`, row });
}

/**
 * The one candidate of a piece: every input on which the clean versions agree with each other and disagree with the
 * original, reported as one bug against the clause, with the first such input as its failing input. None when the
 * original agrees with the clean versions everywhere.
 */
function buildCandidate({ clause, contract, found, piece }: BuildCandidateInput): readonly FoundCandidate[] {
  const [first] = found;

  if (first === undefined) {
    return [];
  }

  const [observed = NOT_LOADED] = first.row.outputs;
  const [expected = ''] = readCleanOutputs(first.row);
  const finding = { expected, label: AGREEMENT_LABEL, line: 1, observed: Option.getOrElse(observed, () => 'none'), path: piece.path };
  const failure = buildShadowFailure(found);

  return [{ clause, contract, failures: [failure], findings: [finding], input: Option.some(first.call), source: 'shadow' }];
}

/** How many clean versions loaded. */
function countLoaded(loaded: readonly boolean[]): number {
  let count = 0;

  for (const isLoaded of loaded) {
    if (isLoaded) {
      count += 1;
    }
  }

  return count;
}

/** Whether the clean versions that loaded give one output on this input. */
function isAgreed(row: InputLine): boolean {
  const clean = readCleanOutputs(row);

  return clean.every((output) => output === clean[0]);
}

type CompareReportInput = Omit<CompareRowsInput, 'isolated'> & { readonly report: HarnessReport };

/** Compares the parsed harness rows and turns disagreements into one candidate. */
function compareReport({ report, ...rest }: CompareReportInput): ShadowComparison {
  const loaded = countLoaded(report.done.loaded);

  if (Option.isSome(report.done.original)) {
    return { kind: 'failed', reason: `the original did not load: ${report.done.original.value}` };
  }

  if (loaded < MIN_CLEAN_VERSIONS) {
    return { kind: 'failed', reason: `only ${String(loaded)} clean versions loaded, and at least ${String(MIN_CLEAN_VERSIONS)} must` };
  }

  const agreed = report.rows.filter((row) => isAgreed(row));

  const found = agreed.flatMap((row) => {
    const disagreement = readDisagreement({ piece: rest.piece, row });

    return Option.toArray(disagreement);
  });

  const candidates = buildCandidate({ ...rest, found });

  return { candidates, disagreements: report.rows.length - agreed.length, inputs: report.rows.length, kind: 'compared' };
}

/**
 * Parses and compares the harness output. The inputs on which every clean version agrees and the original differs make
 * one candidate. Inputs on which the clean versions disagree are dropped and counted. Fewer than two loaded versions
 * compare nothing.
 */
export function compareRows({ isolated, ...rest }: CompareRowsInput): ShadowComparison {
  const parsed = parseHarnessOutput({ isolated });

  if (Result.isFailure(parsed)) {
    return { kind: 'failed', reason: parsed.failure };
  }

  return compareReport({ ...rest, report: parsed.success });
}
