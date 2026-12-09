/** The `sharpen` job: the keeper writes itself faster checks. */
import { access } from 'node:fs/promises';
import { Effect, Exit, Option, Schema } from 'effect';
import { ToolError } from '../../agent/index.mts';
import { readContractPath } from '../../cases/index.mts';
import type { AgentFailure, GateFeedback, Kind, ProposedCheck, Tool } from '../../protocol/index.mts';
import { buildTools } from './build-tools.mts';
import { CHECK_SCHEMA } from './json-schemas.mts';
import { runKeeperJob } from './run-keeper-job.mts';
import { CHECK_RULES, SubmittedChecks } from './submitted-checks.mts';
import type { KeeperContext } from './types.mts';

const SharpenSubmission = Schema.Struct({ checks: SubmittedChecks });

const decodeSubmission = Schema.decodeUnknownOption(SharpenSubmission, { onExcessProperty: 'error' });

/** Input of `runSharpen`. */
export type RunSharpenInput = {
  readonly clauses: readonly string[];
  readonly context: KeeperContext;
  readonly feedback: readonly GateFeedback[];
};

type HasFilesInput = { readonly checks: readonly ProposedCheck[]; readonly context: KeeperContext };

type HasFileInput = { readonly file: string };

/** Whether a file exists. A missing file is an answer here, not an error. */
async function hasFile({ file }: HasFileInput): Promise<boolean> {
  const reaching = Effect.tryPromise(async () => await access(file));
  const exit = await Effect.runPromiseExit(reaching);

  return Exit.isSuccess(exit);
}

/** Whether every file a check names exists under the contract's `assets/`. */
async function hasFiles({ checks, context }: HasFilesInput): Promise<boolean> {
  const files = checks.flatMap((check) => check.files);

  for (const name of files) {
    const file = readContractPath({ contract: context.contract, path: `assets/${name}`, root: context.root });
    // oxlint-disable-next-line no-await-in-loop -- Files are checked in order, and the first missing one answers.
    const found = await hasFile({ file });

    if (!found) {
      return false;
    }
  }

  return true;
}

type CreateSharpenSubmitInput = { readonly context: KeeperContext };

function createSharpenSubmit({ context }: CreateSharpenSubmitInput): Tool {
  async function execute(input: { readonly arguments: unknown }): Promise<string> {
    const submission = decodeSubmission(input.arguments);
    const present = Option.isSome(submission) && (await hasFiles({ checks: submission.value.checks, context }));

    if (!present) {
      throw new ToolError({ message: 'every file a check names must exist under your assets folder; write it first' });
    }

    return 'submitted';
  }

  const parameters = { additionalProperties: false, properties: { checks: { items: CHECK_SCHEMA, type: 'array' } }, required: ['checks'], type: 'object' };

  return { description: 'Submits the checks you wrote. A clause that no command can decide gets none.', execute, name: 'submit_checks', parameters };
}

/** Maximum model requests a sharpen job may spend before aborting without a submission. */
const SHARPEN_MAX_REQUESTS = 18;

/** Verification Ladder guidance added to sharpen instructions to keep checks fast, deterministic, and non-bloated. */
const SHARPEN_LADDER_INSTRUCTIONS = [
  '# Verification Ladder for sharpen',
  'Climb the fastest deterministic rung that genuinely proves or disproves the clause:',
  '1. Crisp structural/AST or static invariant check when the clause is structural.',
  '2. Small, fast, deterministic property, boundary, or state-machine invariant script calling the governed unit directly.',
  '3. Never write bloated end-to-end test suites, full-app harnesses, or sprawling mock layers.',
  '4. Keep exploratory sandbox `run` calls to at most 2-3 quick commands. Do not spin.',
  '5. Checks run with `cwd` = target project root (`{scope}`), while `{assets}` may live outside the target tree during exams. Always resolve project files and imports from `os.getcwd()` / `process.cwd()` (e.g. `sys.path.insert(0, os.getcwd())` in Python) — never from `__file__` or `import.meta.url`. For Go or module-rooted languages where `go run {assets}/...` cannot import repo or `internal/` packages, each check runs in a fresh writable copy of `{scope}`, so copy the check into the target package (e.g. `sh -c \'cp "{assets}/checks/foo_test.go" ./pkg/tenet_check_test.go && go test -run TestTenetCheck ./pkg\'`).',
  '6. If the clause cannot be checked cleanly and deterministically within 3 attempts (or requires human judgment or external infrastructure), call `submit_checks` immediately with `{ "checks": [] }` so a reading decides it.',
].join('\n');

const KIND_LADDER_GUIDANCE = {
  boundary: 'Contract kind: `boundary` — prefer negative and error-path fake round-trips verifying status codes, schema/auth rejections, and resource cleanup.',
  function: 'Contract kind: `function` — prefer a Rung 3 seeded input-domain property loop exercising edge values, boundaries, and domain laws directly against the governed function.',
  machine: 'Contract kind: `machine` — prefer a seeded transition-sequence walk over valid and forbidden state transitions, asserting state invariants after every step.',
  package: 'Contract kind: `package` — prefer a fast static import/export or dependency-boundary check over the governed files.',
} as const satisfies Readonly<Record<Kind, string>>;

function buildSharpenInstructions(kind: Kind | null): string {
  if (kind === null) {
    return SHARPEN_LADDER_INSTRUCTIONS;
  }

  return `${SHARPEN_LADDER_INSTRUCTIONS}\n${KIND_LADDER_GUIDANCE[kind]}`;
}

type FormatFeedbackInput = { readonly entry: GateFeedback };

/**
 * Formats one failure from the gate: the case's kind and name, the answers given, and then why, which carries raw
 * output only on `as-is` or a blind-preserving sanitized error class on an exam case (never case paths or code).
 */
function formatFeedback({ entry }: FormatFeedbackInput): string {
  const why = Option.fromUndefinedOr(entry.why).pipe(Option.map((text) => `. Why: ${text}`));

  return `- ${entry.clause}, ${entry.kind} case ${entry.case}: answered ${entry.got.join(', ')}${Option.getOrElse(why, () => '')}`;
}

const REVISION_HINT = '\nInspect any existing check under checks/ with read before revising or replacing it so you fix what failed.';

type BuildSharpenMessageInput = Pick<RunSharpenInput, 'clauses' | 'feedback'>;

/** Builds the sharpen prompt, adding prior-check revision guidance when exam feedback is present. */
function buildSharpenMessage({ clauses, feedback }: BuildSharpenMessageInput): string {
  const notes = feedback.map((entry) => formatFeedback({ entry }));
  const hint = Option.liftPredicate(REVISION_HINT, () => feedback.length > 0);
  const revision = Option.toArray(hint);

  return [
    'Write yourself faster checks.',
    `\nClauses: ${clauses.join(', ')}.`,
    ...notes,
    ...revision,
    '\nWrite each check under checks/ with write. A check exits 0 when the clause holds.',
    CHECK_RULES,
    '\nRun each check with run to see it pass on the project. Then submit each check command with the files it needs.',
    'Every file under checks/ is part of your checks and is committed, so write only files a check uses. Try an idea with run and an inline command, not a scratch file.',
  ].join('\n');
}

/** Runs the sharpen job and returns the checks the keeper wrote. */
export async function runSharpen({ clauses, context, feedback }: RunSharpenInput): Promise<AgentFailure | readonly ProposedCheck[]> {
  const writer = Option.some(clauses);
  const tools = buildTools({ canAsk: true, context, isCase: false, writer });
  const message = buildSharpenMessage({ clauses, feedback });
  const submit = createSharpenSubmit({ context });
  const extraInstructions = buildSharpenInstructions(context.contract.kind);

  const outcome = await runKeeperJob({
    context,
    extraInstructions,
    job: 'sharpen',
    maxRequests: SHARPEN_MAX_REQUESTS,
    message,
    submit,
    tools,
  });

  if ('failed' in outcome) {
    return outcome.failed;
  }

  const decoded = decodeSubmission(outcome.submitted);

  return Option.getOrThrow(decoded).checks;
}
