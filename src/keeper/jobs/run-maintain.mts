/** The `maintain` job: the keeper updates its checks and notes after the code moved or a clause changed. */
import { Option, Schema } from 'effect';
import type { AgentFailure, Maintenance, Tool } from '../../protocol/index.mts';
import { buildTools } from './build-tools.mts';
import { CHECK_SCHEMA } from './json-schemas.mts';
import { runKeeperJob } from './run-keeper-job.mts';
import { CHECK_RULES, SubmittedChecks, Texts } from './submitted-checks.mts';
import type { KeeperContext } from './types.mts';

/** Maximum model requests a `maintain` job may spend before aborting without a submission. */
const MAINTAIN_MAX_REQUESTS = 10;

const OptionalGoverns = Schema.OptionFromOptionalKey(Texts);
const MaintainSubmission = Schema.Struct({ checks: SubmittedChecks, governs: OptionalGoverns, notes: Schema.Boolean });

type MaintainSubmission = typeof MaintainSubmission.Type;

const decodeSubmission = Schema.decodeUnknownOption(MaintainSubmission, { onExcessProperty: 'error' });

const MAINTAIN_PARAMETERS = {
  additionalProperties: false,
  properties: {
    checks: { description: 'The checks you rewrote. Leave empty when none changed.', items: CHECK_SCHEMA, type: 'array' },
    governs: { description: 'New governed globs, only when paths moved.', items: { type: 'string' }, type: 'array' },
    notes: { description: 'Whether you rewrote notes.md.', type: 'boolean' },
  },
  required: ['checks', 'notes'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

async function acceptMaintenance(): Promise<string> {
  return await Promise.resolve('submitted');
}

const MAINTAIN_SUBMIT = {
  description: 'Submits what you updated.',
  execute: acceptMaintenance,
  name: 'submit_maintenance',
  parameters: MAINTAIN_PARAMETERS,
} as const satisfies Tool;

/** Why the keeper maintains. */
/** A maintain writes checks for no clause in particular. */
const MAINTAINS_NO_CLAUSE = [] as const;

const REASONS = { clause_changed: 'A clause changed.', code_moved: 'The code moved.' } as const satisfies Readonly<Record<string, string>>;

/** Input of `runMaintain`. */
export type RunMaintainInput = {
  readonly context: KeeperContext;
  // ast-grep-ignore: absent-literal-types-typescript -- A missing diff arrives as null, as on the wire.
  readonly diff: string | null;
  readonly reason: keyof typeof REASONS;
};

type FormatDiffInput = Pick<RunMaintainInput, 'diff'>;

function formatDiff({ diff }: FormatDiffInput): string {
  if (diff === null) {
    return '';
  }

  return `\n\`\`\`diff\n${diff}\n\`\`\``;
}

type ReadMaintenanceInput = { readonly submission: MaintainSubmission };

/** What the keeper updated, with `governs` left out when no path moved. */
function readMaintenance({ submission }: ReadMaintenanceInput): Maintenance {
  const { checks, governs, notes } = submission;
  const moved = Option.map(governs, (globs) => ({ governs: globs }));
  const proposed = Option.getOrElse(moved, () => ({}));

  return { checks, notes, ...proposed };
}

/** Runs the maintain job and returns what the keeper updated. */
export async function runMaintain({ context, diff, reason }: RunMaintainInput): Promise<AgentFailure | Maintenance> {
  const writer = Option.some(MAINTAINS_NO_CLAUSE);
  const tools = buildTools({ canAsk: true, context, isCase: false, writer });
  const change = formatDiff({ diff });

  const message = [
    REASONS[reason],
    change,
    '\nUpdate your checks under checks/ and notes.md with write so they fit the change, and run each check you touch.',
    CHECK_RULES,
    '\nSubmit the checks you rewrote, whether you rewrote notes.md, and new governed globs only if paths moved.',
  ].join('\n');

  const outcome = await runKeeperJob({ context, job: 'maintain', maxRequests: MAINTAIN_MAX_REQUESTS, message, submit: MAINTAIN_SUBMIT, tools });

  if ('failed' in outcome) {
    return outcome.failed;
  }

  const decoded = decodeSubmission(outcome.submitted);
  const submission = Option.getOrThrow(decoded);

  return readMaintenance({ submission });
}
