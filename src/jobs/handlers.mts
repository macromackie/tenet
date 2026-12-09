/** The dispatch table: the handler of each job. */
import type { Option } from 'effect';
import type { JobError } from '../protocol/index.mts';
import { answerQuestion } from './answer/index.mts';
import { decideContracts } from './decide/index.mts';
import { runContractExams } from './exam/index.mts';
import type { HandleInput, Handlers, JobResult } from './handle.mts';
import {
  type LeadWorkInput,
  openLeadJob,
  repairViolations,
  requireClause,
  runWeakestImprovement,
  scanProject,
} from './lead/index.mts';
import { type JobWorkInput, openJob, openSelectedJob, type SelectedWorkInput } from './ports/index.mts';

/** Runs one `ask` job: the named keeper answers the question, or explains the contract state when null. */
async function handleAsk({ emit, flushEvents, request, signal }: HandleInput<'ask'>): Promise<JobResult> {
  const found = request.contracts.find((one) => one.name === request.payload.contract);

  if (found === undefined) {
    const message = `the payload names an unknown contract ${JSON.stringify(request.payload.contract)}`;

    return { costUsd: 0, error: { code: 'bad_request', message }, requests: 0 };
  }

  const contract = found;

  async function runWork({ ports }: JobWorkInput): Promise<Option.Option<JobError>> {
    return await answerQuestion({ contract, ports, request });
  }

  return await openJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runWork, signal });
}

/** Decides the selected clauses. */
async function decideSelected({ ports, selected }: SelectedWorkInput): Promise<void> {
  await decideContracts({ ports, selected });
}

/** Runs one `check` job: decides the listed clauses and emits one `clause` event for each. */
async function handleCheck({ emit, flushEvents, request, signal }: HandleInput<'check'>): Promise<JobResult> {
  return await openSelectedJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runSelected: decideSelected, signal });
}

/** Runs one `examine` job: runs the gate on the listed clauses, sharpening first when `sharpen` is true. */
async function handleExamine({ emit, flushEvents, request, signal }: HandleInput<'examine'>): Promise<JobResult> {
  const { sharpen } = request.payload;

  async function runExams({ ports, selected }: SelectedWorkInput): Promise<void> {
    await runContractExams({ feedback: [], listedFirst: [], ports, selected, shouldSharpen: sharpen });
  }

  return await openSelectedJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runSelected: runExams, signal });
}

/** Runs one `fix` job: the lead repairs violated clauses with patches accepted by keepers and the fixed suite. */
async function handleFix({ emit, flushEvents, request, signal }: HandleInput<'fix'>): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await repairViolations({ ...input, request });
  }

  return await openLeadJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runLead, signal });
}

/** Runs one `improve` job: one round of draft, sharpen, examine, find, judge and fix on each piece, weakest first. */
async function handleImprove({ emit, flushEvents, request, signal }: HandleInput<'improve'>): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await runWeakestImprovement({ ...input, request });
  }

  return await openLeadJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runLead, signal });
}

/** Runs one `require` job: places the stated sentence in a contract or notes, or raises a question, then examines it. */
async function handleRequire({ emit, flushEvents, request, signal }: HandleInput<'require'>): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await requireClause({ ...input, request });
  }

  return await openLeadJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runLead, signal });
}

/** Runs one `scan` job: sorts paths into pieces, drafts missing contracts, examines clauses, and decides them. */
async function handleScan({ emit, flushEvents, request, signal }: HandleInput<'scan'>): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await scanProject({ ...input, request });
  }

  return await openLeadJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runLead, signal });
}

/** The handler of each job. */
export const handlers = {
  ask: handleAsk,
  check: handleCheck,
  examine: handleExamine,
  fix: handleFix,
  improve: handleImprove,
  require: handleRequire,
  scan: handleScan,
} as const satisfies Handlers;
