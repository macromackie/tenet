import { Option } from 'effect';
import type { Clause, Contract, Failure } from '../../protocol/index.mts';
import type { FoundCandidate } from '../find/index.mts';
import { HARNESS_ARGV, MAX_LISTED_INPUTS, MIN_CLEAN_VERSIONS } from './constants.mts';
import type { InputLine } from './harness-lines.mts';
import type { HarnessReport } from './parse-harness-output.mts';
import type { ShadowComparison, ShadowPiece } from './types.mts';

/** Input of `compareRows`. `clause` is the clause the shadow candidates are reported against. */
type CompareRowsInput = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly piece: ShadowPiece;
  readonly report: HarnessReport;
};

type RowInput = Omit<CompareRowsInput, 'report'> & { readonly row: InputLine };

const NOT_LOADED = Option.none<string>();
const AGREEMENT_LABEL = 'clean rewrites agree with each other and disagree with the code';

/** One input on which every clean version agrees and the original differs: the call, and each version's output. */
type Disagreement = { readonly call: string; readonly row: InputLine };

type DescribeRowInput = Disagreement;
type ReadDisagreementInput = Pick<RowInput, 'piece' | 'row'>;
type BuildCandidateInput = Omit<RowInput, 'row'> & { readonly found: readonly Disagreement[] };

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
  const note = `and ${String(more)} more inputs like these`;
  const tail = Option.liftPredicate(note, () => more > 0);
  const output = [...listed, ...Option.toArray(tail)].join('\n\n');

  return { by: 'check', output, run: HARNESS_ARGV };
}

/** The clean outputs of one row, leaving out versions that did not load. */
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

/**
 * Compares the harness rows. The inputs on which every clean version agrees and the original differs make one
 * candidate. Inputs on which the clean versions disagree are dropped and counted. Fewer than two loaded versions
 * compare nothing.
 */
export function compareRows({ report, ...rest }: CompareRowsInput): ShadowComparison {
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
