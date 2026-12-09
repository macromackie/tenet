/** The `check` job: does the contract still hold on this tree? */
import { Option, Schema } from 'effect';
import { ToolError } from '../../agent/index.mts';
import { type CheckRun, type Decision, type FailedDecision, Finding, State, type Tool, type Tree } from '../../protocol/index.mts';
import type { OpenedTree } from '../types.mts';
import { verifyDecisions } from '../verify-decisions.mts';
import { buildTools } from './build-tools.mts';
import { FINDING_SCHEMA } from './json-schemas.mts';
import { runKeeperJob } from './run-keeper-job.mts';
import type { KeeperContext } from './types.mts';

/** A check job writes nothing. */
const READ_ONLY = Option.none<readonly string[]>();

/** At most this many characters of a failing check's output go into the message. */
const OUTPUT_CHARS = 2_000;

/** Maximum model requests a reading/check job may spend before aborting without a submission. */
const CHECK_MAX_REQUESTS = 12;

/** Source-first reading guidance to prevent reading exams from spawning slow full test suites unnecessarily. */
const CHECK_READING_INSTRUCTIONS = [
  '# Reading check efficiency',
  'Inspect the governed source directly with `read` first before spawning heavy test runners or full test suites.',
  'Run at most one targeted command if execution is genuinely needed to settle an edge case, then call `submit_check` immediately.',
].join('\n');

/** How a keeper answers for a listed check that did not hold. */
const EXPLAIN_RULES = [
  '\nWhen the code breaks the sentence, submit violated with a span and, only if you can, a fix.',
  'When the check is at fault, submit unverified and say in your one sentence what is wrong with the check: it died, its stand-in lacks what the code now calls, or it demands a shape the sentence does not require.',
  'When you cannot tell, submit violated.',
] as const;

const Findings = Schema.Array(Finding);
const SubmittedDecision = Schema.Struct({ clause: Schema.String, findings: Findings, state: State, why: Schema.String });
const SubmittedDecisions = Schema.Array(SubmittedDecision);
const CheckSubmission = Schema.Struct({ decisions: SubmittedDecisions });

type CheckSubmission = typeof CheckSubmission.Type;

const decodeSubmission = Schema.decodeUnknownOption(CheckSubmission, { onExcessProperty: 'error' });

/** Input of `runCheck`. */
export type RunCheckInput = {
  readonly clauses: readonly string[];
  readonly context: KeeperContext;
  // ast-grep-ignore: absent-literal-types-typescript -- A missing diff arrives as null, as on the wire.
  readonly diff: string | null;
  readonly failures: readonly CheckRun[];
  readonly tree: Tree;
};

type CreateCheckSubmitInput = { readonly clauses: readonly string[] };

type HasEveryClauseInput = CreateCheckSubmitInput & { readonly submission: CheckSubmission };

/** Whether the submission decides each asked clause exactly once. */
function hasEveryClause({ clauses, submission }: HasEveryClauseInput): boolean {
  const decided = submission.decisions.map((entry) => entry.clause);
  const decidedClauses = new Set(decided);

  return decided.length === clauses.length && decidedClauses.size === decided.length && clauses.every((clause) => decidedClauses.has(clause));
}

function createCheckSubmit({ clauses }: CreateCheckSubmitInput): Tool {
  const decision = {
    additionalProperties: false,
    properties: {
      clause: { enum: clauses, type: 'string' },
      findings: { items: FINDING_SCHEMA, type: 'array' },
      state: { enum: ['holds', 'violated', 'unverified'], type: 'string' },
      why: { description: 'One sentence.', type: 'string' },
    },
    required: ['clause', 'state', 'why', 'findings'],
    type: 'object',
  };

  async function execute(input: { readonly arguments: unknown }): Promise<string> {
    const submission = decodeSubmission(input.arguments);

    if (Option.isNone(submission) || !hasEveryClause({ clauses, submission: submission.value })) {
      throw new ToolError({ message: 'submit exactly one decision for each asked clause' });
    }

    return await Promise.resolve('submitted');
  }

  const parameters = { additionalProperties: false, properties: { decisions: { items: decision, type: 'array' } }, required: ['decisions'], type: 'object' };

  return { description: 'Submits one decision for each asked clause.', execute, name: 'submit_check', parameters };
}

type FormatMessageInput = Omit<RunCheckInput, 'context'>;

type FormatFailureInput = { readonly failure: CheckRun };

function formatFailure({ failure }: FormatFailureInput): string {
  const output = failure.output.slice(-OUTPUT_CHARS);
  const command = failure.run.join(' ');
  const exit = String(failure.exit);

  return `- ${failure.clause}: \`${command}\` ended ${failure.result} with exit ${exit}\n${output}`;
}

function formatMessage({ clauses, diff, failures }: FormatMessageInput): string {
  const lines = ['Here is a change. Does your contract still hold?', `\nDecide these clauses: ${clauses.join(', ')}.`];

  if (diff !== null) {
    lines.push(`\nThe change:\n\`\`\`diff\n${diff}\n\`\`\``);
  }

  if (failures.length > 0) {
    const explained = failures.map((failure) => formatFailure({ failure }));

    lines.push('\nThese listed checks did not hold. For each one, decide whether the code breaks the sentence or the check is at fault:', ...explained, ...EXPLAIN_RULES);
  }

  lines.push('\nRead the governed files first (run a targeted command only if needed). Submit holds, violated or unverified for each clause, one sentence why, and findings.');

  return lines.join('\n');
}

type FailAllInput = CreateCheckSubmitInput & { readonly failure: FailedDecision['failure'] };

function failAll({ clauses, failure }: FailAllInput): readonly FailedDecision[] {
  return clauses.map((clause) => ({ clause, failure, findings: [], state: 'unverified', why: failure.message }));
}

type TreeInput = RunCheckInput & { readonly opened: OpenedTree };

/** Runs the job with `read` and `run` on the opened tree, then verifies what the keeper found. */
async function decideOnTree(input: TreeInput): Promise<readonly (Decision | FailedDecision)[]> {
  const { clauses, context, opened, tree } = input;
  const tools = buildTools({ canAsk: true, context, isCase: tree.case !== undefined, ...(opened.case && { opened: opened.case }), writer: READ_ONLY });
  const submit = createCheckSubmit({ clauses });
  const message = formatMessage(input);

  const outcome = await runKeeperJob({
    context,
    extraInstructions: CHECK_READING_INSTRUCTIONS,
    job: 'check',
    maxRequests: CHECK_MAX_REQUESTS,
    message,
    submit,
    tools,
  });

  if ('failed' in outcome) {
    return failAll({ clauses, failure: outcome.failed });
  }

  const decoded = decodeSubmission(outcome.submitted);
  const { decisions } = Option.getOrThrow(decoded);

  return await verifyDecisions({ contract: context.contract, decisions, failures: input.failures, runIsolated: context.runIsolated, tree });
}

/** Runs the check. A job that fails leaves every asked clause `unverified`, with the failure attached. */
export async function runCheck(input: RunCheckInput): Promise<readonly (Decision | FailedDecision)[]> {
  const { context, tree } = input;
  const opened = await context.openTree({ contract: context.contract, tree });

  try {
    return await decideOnTree({ ...input, opened });
  } finally {
    await opened.close();
  }
}
