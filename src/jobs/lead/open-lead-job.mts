/** The frame of a job the lead runs: `scan`, `require`, `fix` and `improve`. */
import { Option } from 'effect';
import type { ContractHome, LeadPorts } from '../../lead/index.mts';
import type { Emit, JobError, Request } from '../../protocol/index.mts';
import { type JobEnding, type JobWorkInput, type Models, openJob, type Ports } from '../ports/index.mts';

/**
 * Input of the lead's work: where the run keeps contracts, its ports for lead jobs, the job's models and the job's
 * ports.
 */
export type LeadWorkInput = { readonly home: ContractHome; readonly lead: LeadPorts; readonly models: Models; readonly ports: Ports };

/** Input of `openLeadJob`. `runLead` resolves with the error the job ends with, or none. */
type OpenLeadJobInput = {
  readonly emit: Emit;
  readonly flushEvents?: () => Promise<void>;
  readonly request: Request;
  readonly runLead: (input: LeadWorkInput) => Promise<Option.Option<JobError>>;
  readonly signal: AbortSignal;
};

/** The error of a lead job with no model to run it. */
const NO_MODEL = { code: 'no_model', message: 'this job runs the lead, which needs a model key' } as const satisfies JobError;

/** The error of a lead job whose budget is spent before it starts. */
const BUDGET_SPENT = { code: 'budget', message: 'the budget is spent, so the lead may not start' } as const satisfies JobError;

/** Input of `runWork`: the input of the job's `runWork` port. */
type RunWorkInput = JobWorkInput;

/**
 * Runs the lead's work in the frame of `openJob`. Without models the job ends with `no_model`, and with a spent budget
 * with `budget`, before any model request: that is the one run a spent budget fails, since it could do nothing at all.
 * The lead runs on the lead model with the `read` tool. The root, the state directory and `private` decide where
 * every contract the run makes lives.
 */
export async function openLeadJob({ emit, flushEvents, request, runLead, signal }: OpenLeadJobInput): Promise<JobEnding> {
  async function runWork({ ports }: RunWorkInput): Promise<Option.Option<JobError>> {
    if (Option.isNone(ports.models)) {
      return Option.some(NO_MODEL);
    }

    const models = ports.models.value;

    if (models.budget.isSpent()) {
      return Option.some(BUDGET_SPENT);
    }

    const lead = { emit: ports.emit, model: ports.settings.models.lead, runAgent: models.runAgent, tools: [ports.lead.read] };
    const home = { isPrivate: ports.settings.private, root: ports.root, stateDirectory: ports.stateDirectory };

    return await runLead({ home, lead, models, ports });
  }

  return await openJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runWork, signal });
}
