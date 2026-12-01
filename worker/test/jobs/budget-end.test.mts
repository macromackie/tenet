/** A spent budget ends `scan` and `improve` normally: what finished is kept, and `improve` still sends its funnel. */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { runWeakestImprovement, type LeadWorkInput, scanProject } from '../../jobs/index.mts';
import type { AgentInput, AgentOutcome, Event, JobError, Request } from '../../protocol/index.mts';
import { buildProject, openTestPorts, SETTINGS } from './support/index.mts';

/** Every lead job fails because the run spent its budget. */
const SPENT = { costUsd: 0, failed: { kind: 'budget', message: 'the run spent its dollar budget before this job started' } } as const satisfies AgentOutcome;

/** A survey job that sorts the new file as one function piece. */
const SURVEYED = { costUsd: 0, submitted: { not_code: [], pieces: [{ imports: [], kind: 'function', path: 'src/fresh.mjs', reason: '', split: [] }] }, turns: 1 } as const satisfies AgentOutcome;

/** The project's files: one a contract governs, and one no contract governs. */
const FILES = { 'src/clamp.mjs': 'export const clamp = (v) => v;\n', 'src/fresh.mjs': 'export const fresh = 1;\n' } as const;

type Job = 'improve' | 'scan';

type Ended = { readonly error: Option.Option<JobError>; readonly events: readonly Event[] };

type RunEndInput = { readonly answerLead: (agent: AgentInput) => AgentOutcome; readonly context: TestContext; readonly job: Job };

type OpenWorkInput = Pick<RunEndInput, 'answerLead' | 'job'> & { readonly request: Request<Job> };

/** The lead's work input on fake models whose budget is spent, and the events the job emits. */
function openWork({ answerLead, job, request }: OpenWorkInput): { readonly events: readonly Event[]; readonly work: LeadWorkInput } {
  const { events, ports } = openTestPorts({ request: { ...request, job }, script: { isSpent: true } });
  const models = Option.getOrThrow(ports.models);

  async function runAgent(agent: AgentInput): Promise<AgentOutcome> {
    const outcome = answerLead(agent);

    return await Promise.resolve(outcome);
  }

  const lead = { emit: ports.emit, model: SETTINGS.models.lead, runAgent, tools: [ports.lead.read] };
  const home = { isPrivate: false, root: request.root, stateDirectory: request.state_dir };

  return { events, work: { home, lead, models, ports } };
}

/** Runs one `scan` or `improve` job on a project with one contract and one file no contract governs. */
async function runEnd({ answerLead, context, job }: RunEndInput): Promise<Ended> {
  const built = await buildProject({ clauses: [{ id: 'in-range' }], context, files: FILES });
  const contract = { ...built.contract, governed: ['src/clamp.mjs'] };
  const payload = { files: Object.keys(FILES), paths: [] };
  const fields = { contracts: [contract], payload, protocol: 1, root: built.root, settings: SETTINGS, state_dir: join(built.root, '.tenet') } as const;
  const { events, work } = openWork({ answerLead, job, request: { ...fields, job } });

  if (job === 'scan') {
    return { error: await scanProject({ ...work, request: { ...fields, job } }), events };
  }

  return { error: await runWeakestImprovement({ ...work, request: { ...fields, job } }), events };
}

/** The survey sorts the new file, and every later lead job finds the budget spent. */
function answerSurveyThenSpent(agent: AgentInput): AgentOutcome {
  if (agent.job.startsWith('survey-')) {
    return SURVEYED;
  }

  return SPENT;
}

/** Every lead job finds the budget spent. */
function answerSpent(): AgentOutcome {
  return SPENT;
}

/** Clause: lead/tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (a budget spent in the survey). */
async function checkImproveFunnel(context: TestContext): Promise<void> {
  const ended = await runEnd({ answerLead: answerSpent, context, job: 'improve' });
  const funnel = ended.events.filter((event) => event.event === 'funnel');

  assert.equal(ended.error._tag, 'None');
  assert.deepEqual(funnel, [{ bugs_confirmed: 0, candidates: 0, clauses_passed: 0, event: 'funnel', fixes_kept: 0, pieces_visited: 0 }]);
}

/** Clause: keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (a scan whose draft the budget stopped). */
async function checkScanKeeps(context: TestContext): Promise<void> {
  const ended = await runEnd({ answerLead: answerSurveyThenSpent, context, job: 'scan' });
  const pieces = ended.events.filter((event) => event.event === 'piece').map((event) => JSON.stringify(event));

  assert.equal(ended.error._tag, 'None');
  assert.deepEqual(pieces, ['{"event":"piece","kind":"function","path":"src/fresh.mjs"}']);
}

void describe('a spent budget', () => {
  void it('ends improve with its funnel', async (context) => await checkImproveFunnel(context));
  void it('ends scan with the pieces it sorted kept', async (context) => await checkScanKeeps(context));
});
