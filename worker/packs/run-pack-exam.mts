/** The pack exam over every selected pack contract: `bless` examines and writes receipts, `test` checks them offline. */
import { availableParallelism } from 'node:os';
import { Effect } from 'effect';
import { createLimiter } from '../agent/index.mts';
import type { Limiters } from './grade-contract.mts';
import { readFailures } from './read-failures.mts';
import { readPacks } from './read-packs.mts';
import { readSettings } from './read-settings.mts';
import { renderReport } from './render-report.mts';
import { runContract } from './run-contract.mts';
import type { Budget, ContractResult, Options, PackContract, ToolEnv } from './types.mts';

/** Input of `runPackExam`. `env` is what the tool read from its own environment. */
type RunPackExamInput = { readonly env: ToolEnv; readonly options: Options };

/** The report, whether every clause passed, and what the reading jobs spent. */
export type PackExamRun = { readonly hasPassed: boolean; readonly report: string; readonly spentUsd: number };

const PACKS = new URL('../../packs/', import.meta.url);

/** Every contract may wait on the limiters at once; the limiters bound what runs. */
const CONTRACT_CONCURRENCY = 256;

type CreateBudgetInput = { readonly jobs: number; readonly usd: number };

/** One budget for every reading job. Jobs that start together share what is left, so together they stay inside it. */
function createBudget({ jobs, usd }: CreateBudgetInput): Budget {
  let spent = 0;

  function readShare(): number {
    return Math.max(usd - spent, 0) / jobs;
  }

  function readSpent(): number {
    return spent;
  }

  function recordSpend(cost: number): void {
    spent += cost;
  }

  return { readShare, readSpent, recordSpend };
}

type CreateLimitersInput = { readonly readingJobs: number };

/** Script jobs run one per core; reading jobs mostly wait on the model, so more of them run at once. */
function createLimiters({ readingJobs }: CreateLimitersInput): Limiters {
  const cores = availableParallelism();
  const script = createLimiter({ maxJobs: cores });
  const reading = createLimiter({ maxJobs: readingJobs });

  return { reading, script };
}

/** Runs the chosen mode on every selected contract, contracts in parallel, and renders the report. */
export async function runPackExam({ env, options }: RunPackExamInput): Promise<PackExamRun> {
  const contracts = await readPacks({ folder: PACKS.pathname, names: options.names });
  const { envs, keeper } = await readSettings({ env, includeReading: options.includeReading, mode: options.mode });
  const limiters = createLimiters({ readingJobs: options.readingJobs });
  const budget = createBudget({ jobs: options.readingJobs, usd: options.budgetUsd });

  async function runOne(contract: PackContract): Promise<ContractResult> {
    return await runContract({ budget, contract, envs, keeper, limiters, options });
  }

  const running = Effect.forEach(contracts, (contract) => Effect.promise(async () => await runOne(contract)), { concurrency: CONTRACT_CONCURRENCY });
  const results = await Effect.runPromise(running);
  const failures = await readFailures({ contracts: results });
  const report = renderReport({ contracts: results, failures });

  return { hasPassed: failures.length === 0, report, spentUsd: budget.readSpent() };
}
