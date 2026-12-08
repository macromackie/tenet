/**
 * The pack exam. `bless` examines every clause of the pack contracts that lack a current receipt entry, through the
 * worker's one gate, and writes each contract's `assets/receipt.json` into the pack source. `test` runs every script
 * exam again offline and checks that every shipped entry is current and passed. Run it as `mise run packs:bless` or
 * `mise run packs:test` from the repository root.
 */
// ast-grep-ignore: stream-imports-typescript -- This entry point is the tool's only writer of its report.
import { argv, env, exit, stderr, stdout } from 'node:process';
import { Option } from 'effect';
import { readOptions } from './read-options.mts';
import { type PackExamRun, runPackExam } from './run-pack-exam.mts';
import type { ToolEnv } from './types.mts';

/** The exit code when a clause did not pass. */
const FAILED = 1;

/** Where the tool's own arguments start, after `node` and the script. */
const FIRST_ARGUMENT = 2;

const MS_PER_SECOND = 1_000;

/** Digits of a dollar amount in the summary line. */
const USD_DIGITS = 4;

/** What the tool reads from its environment. The key is passed to reading jobs only, and never printed. */
function readToolEnv(): ToolEnv {
  const baseUrl = Option.fromUndefinedOr(env['OPENROUTER_BASE_URL']);
  const key = Option.fromUndefinedOr(env['OPENROUTER_API_KEY']);

  return { baseUrl, home: env['HOME'] ?? '', key, path: env['PATH'] ?? '' };
}

type WriteReportInput = { readonly mode: string; readonly run: PackExamRun; readonly seconds: number };

/** Prints the report, and on standard error how long the run took and what its readings spent. */
function writeReport({ mode, run, seconds }: WriteReportInput): void {
  const spent = run.spentUsd.toFixed(USD_DIGITS);
  const summary = `${mode} took ${String(seconds)} s; reading jobs spent ${spent} USD\n`;

  stdout.write(run.report);
  stderr.write(summary);
}

function clearModelEnvIfTesting(mode: string): void {
  if (mode !== 'test') {
    return;
  }

  Reflect.deleteProperty(env, 'OPENROUTER_API_KEY');
  Reflect.deleteProperty(env, 'OPENROUTER_BASE_URL');
}

async function hasPackExamPassed(options: ReturnType<typeof readOptions>): Promise<boolean> {
  const started = Date.now();
  const toolEnv = readToolEnv();
  const run = await runPackExam({ env: toolEnv, options });
  const elapsed = Date.now() - started;
  const seconds = Math.round(elapsed / MS_PER_SECOND);

  writeReport({ mode: options.mode, run, seconds });

  return run.hasPassed;
}

/** Runs the tool, prints its report, and exits with `FAILED` when a test found a clause that did not pass. */
async function main(): Promise<void> {
  const commandArguments = argv.slice(FIRST_ARGUMENT);
  const options = readOptions({ argv: commandArguments });

  clearModelEnvIfTesting(options.mode);

  const hasPassed = await hasPackExamPassed(options);

  if (options.mode === 'test' && !hasPassed) {
    exit(FAILED);
  }
}

// oxlint-disable-next-line node/no-top-level-await -- Nothing imports this module; it is the tool's entry point.
await main();
