/** Executes the compiled `bin/tenet` CLI (or `bun src/tenet.mts` when not yet built) with `--json`. */
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { env, execPath } from 'node:process';
import { Result, Schema } from 'effect';
import { Report } from 'tenet/report';
import type { ClampProject } from './create-clamp-project.mts';
import { isRegularFile } from './is-regular-file.mts';
import { runSubprocess } from './run-subprocess.mts';

const CORE_DIR = resolve(import.meta.dirname, '../..');
const COMPILED_BINARY = resolve(CORE_DIR, 'bin/tenet');
const SOURCE_ENTRY = resolve(CORE_DIR, 'src/tenet.mts');
const DEFAULT_PATH = '/usr/bin:/bin';
const decodeReport = Schema.decodeUnknownResult(Report, { onExcessProperty: 'error' });

/** Decoded JSON report, raw parsed value, exit code, and standard error from one CLI invocation. */
type CliOutcome = Readonly<{ code: number; report: Report; stderr: string; value: unknown }>;

/** Input of `runTenetJson`. */
type RunCliInput = Readonly<{
  args: readonly string[];
  extraEnv: Readonly<Record<string, string>>;
  project: ClampProject;
}>;

type Invocation = Readonly<{ command: string; prefixArgs: readonly string[] }>;

async function resolveInvocation(): Promise<Invocation> {
  const hasCompiled = await isRegularFile(COMPILED_BINARY);

  if (hasCompiled) {
    return { command: COMPILED_BINARY, prefixArgs: [] };
  }

  return { command: execPath, prefixArgs: [SOURCE_ENTRY] };
}

type ParseReportInput = Readonly<{ code: number; stderr: string; stdout: string }>;

function parseReportJson({ code, stderr, stdout }: ParseReportInput): Readonly<{ report: Report; value: unknown }> {
  const trimmed = stdout.trim();
  const exitText = String(code);

  assert.ok(trimmed.length > 0, `expected JSON on stdout (exit ${exitText}): ${stderr}`);

  const value: unknown = JSON.parse(trimmed);
  const decoded = decodeReport(value);
  const report = Result.getOrThrow(decoded);

  return { report, value };
}

/** Runs `tenet <args> --json` in `project.root` and returns the exit code and decoded `tenet.report/1`. */
export async function runTenetJson({ args, extraEnv, project }: RunCliInput): Promise<CliOutcome> {
  const { command, prefixArgs } = await resolveInvocation();
  const fullArgs = [...prefixArgs, ...args, '--json'];
  const childEnv = { HOME: project.home, PATH: env['PATH'] ?? DEFAULT_PATH, ...extraEnv };
  const output = await runSubprocess({ args: fullArgs, command, cwd: project.root, env: childEnv });
  const { report, value } = parseReportJson(output);

  return { code: output.code, report, stderr: output.stderr, value };
}
