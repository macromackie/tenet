/** The tool's command line: `bless` or `test`, flags, and pack or contract names. */
import { Option, Schema } from 'effect';
import { type Options, PackExamError } from './types.mts';

/** Input of `readOptions`: the arguments after the script. */
type ReadOptionsInput = { readonly argv: readonly string[] };

const ModeArgument = Schema.Literals(['bless', 'test']);
const decodeMode = Schema.decodeUnknownOption(ModeArgument, { onExcessProperty: 'error' });
const DEFAULT_BUDGET_USD = 5;
const DEFAULT_READING_JOBS = 12;
const USAGE = 'usage: main.mts bless|test [--no-reading] [--retry-failed] [--budget <usd>] [--reading-jobs <n>] [pack or contract names]';
const valuedFlags: ReadonlySet<string> = new Set(['--budget', '--reading-jobs']);
const knownFlags: ReadonlySet<string> = new Set(['--budget', '--no-reading', '--reading-jobs', '--retry-failed']);

type ReadNumberInput = { readonly argv: readonly string[]; readonly fallback: number; readonly flag: string };

/** The number after a flag, or the fallback when the flag is absent. */
function readNumber({ argv, fallback, flag }: ReadNumberInput): number {
  const at = argv.indexOf(flag);

  if (at === -1) {
    return fallback;
  }

  const value = Number(argv[at + 1]);

  if (!Number.isFinite(value) || value <= 0) {
    const message = `${JSON.stringify(flag)} takes a positive number. ${USAGE}`;

    throw new PackExamError({ message });
  }

  return value;
}

/** Input of `readNames`: the arguments, as for `readOptions`. */
type ReadNamesInput = ReadOptionsInput;

/** The names on the command line: every argument that is not a flag or a flag's value. */
function readNames({ argv }: ReadNamesInput): readonly string[] {
  const positions = [...argv.keys()];

  const named = positions.filter((index) => {
    const argument = argv[index] ?? '';
    const before = argv[index - 1] ?? '';

    return !argument.startsWith('--') && !valuedFlags.has(before);
  });

  return named.map((index) => argv[index] ?? '');
}

/** Reads the command line. An unknown mode or flag ends the tool with the usage. */
export function readOptions({ argv }: ReadOptionsInput): Options {
  const [first = '', ...rest] = argv;
  const mode = decodeMode(first);
  const unknown = rest.filter((argument) => argument.startsWith('--') && !knownFlags.has(argument));

  if (Option.isNone(mode) || unknown.length > 0) {
    throw new PackExamError({ message: USAGE });
  }

  const budgetUsd = readNumber({ argv: rest, fallback: DEFAULT_BUDGET_USD, flag: '--budget' });
  const readingJobs = readNumber({ argv: rest, fallback: DEFAULT_READING_JOBS, flag: '--reading-jobs' });
  const flags = { includeReading: !rest.includes('--no-reading'), shouldRetryFailed: rest.includes('--retry-failed') };
  const names = readNames({ argv: rest });

  return { ...flags, budgetUsd, mode: mode.value, names, readingJobs };
}
