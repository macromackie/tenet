/** Produces blind-preserving error diagnostics from candidate check runs without leaking case paths or code. */
import type { CheckEntry, CheckRun } from '../protocol/index.mts';
import type { CaseRuns } from './types.mts';

type ReadCaseDiagnosticsInput = {
  readonly caseRuns: readonly CaseRuns[];
  readonly listed: readonly CheckEntry[];
};

const EXIT_PERMISSION_DENIED = 126;
const EXIT_NOT_FOUND = 127;

const NULL_EXIT_PATTERNS = [
  [/timed?\s*out/iv, 'timed out'],
  [/limit|memory|oom|killed/iv, 'resource limit exceeded'],
  [/spawn|enoent|not found/iv, 'command could not start (missing executable or bad argv)'],
] as const satisfies readonly (readonly [RegExp, string])[];

const EXIT_ERROR_PATTERNS = [
  [/PermissionError|permission denied/iv, 'permission denied'],
  [/command not found/iv, 'missing executable'],
  [/error\[E|error TS\d+|cannot find package|\bundefined:/v, 'compile/type error'],
  [/panicked at|\bpanic:/v, 'panic/runtime error'],
  [/SyntaxError|IndentationError|TabError|ParseError|unexpected token/iv, 'syntax error'],
  [/ImportError|ModuleNotFoundError|ERR_MODULE_NOT_FOUND|Cannot find module|no required module/iv, 'import/module error'],
  [/FileNotFoundError|ENOENT|No such file/iv, 'missing file/path error'],
  [/TypeError|AttributeError|NameError|ReferenceError|ValueError|KeyError|RuntimeError/iv, 'runtime error'],
] as const satisfies readonly (readonly [RegExp, string])[];

function classifyNullExit(output: string): string {
  const found = NULL_EXIT_PATTERNS.find(([pattern]) => pattern.test(output));

  if (found !== undefined) {
    return found[1];
  }

  return 'timed out or terminated without an exit code';
}

type ClassifyCodedExitInput = { readonly code: number; readonly output: string };

function classifyCodedExit({ code, output }: ClassifyCodedExitInput): string {
  if (code === EXIT_NOT_FOUND) {
    return 'exit 127: missing executable (not found)';
  }

  if (code === EXIT_PERMISSION_DENIED) {
    return 'exit 126: permission denied (not executable)';
  }

  const textCode = String(code);
  const found = EXIT_ERROR_PATTERNS.find(([pattern]) => pattern.test(output));

  if (found !== undefined) {
    return `exit ${textCode}: ${found[1]}`;
  }

  return `exit ${textCode}: syntax/import/runtime error`;
}

/** Classifies an erroring check run into a blind-preserving diagnostic class without copying any output text. */
function classifyErrorDiagnostic(run: CheckRun): string {
  if (run.exit === null) {
    return classifyNullExit(run.output);
  }

  return classifyCodedExit({ code: run.exit, output: run.output });
}

/** Collects one blind-preserving diagnostic class per case where a listed check ended in an error. */
export function readCaseDiagnostics({ caseRuns, listed }: ReadCaseDiagnosticsInput): Readonly<Record<string, string>> {
  const entries: (readonly [string, string])[] = [];

  for (const { case: exam, rounds } of caseRuns) {
    const listedRuns = rounds.flatMap((round) => round.filter((paired) => listed.includes(paired.check)).map((paired) => paired.run));
    const errored = listedRuns.find((run) => run.result === 'error');

    if (errored !== undefined) {
      const label = classifyErrorDiagnostic(errored);

      entries.push([exam.name, label]);
    }
  }

  // ast-grep-ignore: object-from-entries-typescript -- Diagnostics map each case name to one sanitized class string.
  return Object.fromEntries(entries);
}
