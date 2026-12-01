/** One exam of one clause through the gate, with the keeper's reading when a model is there. */
import { Option } from 'effect';
import { runCancellable } from '../../agent/index.mts';
import { hashBytes, hashCases, readContractPath } from '../../cases/index.mts';
import { runGateExam, type Examined, type Read, type ReadInput } from '../../gate/index.mts';
import type { AgentFailure, CasesFile, CheckEntry, Decision, FailedDecision } from '../../protocol/index.mts';
import type { Models } from '../ports/index.mts';
import type { ClauseWork } from './types.mts';

/** Input of `runGate`. */
type RunGateInput = {
  readonly cases: CasesFile;
  readonly checks: readonly CheckEntry[];
  readonly work: ClauseWork;
};

/** Input of `buildRead`. */
type BuildReadInput = { readonly models: Models; readonly work: ClauseWork };

/** Input of `failReading`. */
type FailReadingInput = { readonly clauses: readonly string[]; readonly failure: AgentFailure };

/** A reading that could not start: every clause `unverified`, with the failure that stopped it. */
function failReading({ clauses, failure }: FailReadingInput): readonly FailedDecision[] {
  return clauses.map((clause) => ({ clause, failure, findings: [], state: 'unverified', why: failure.message }));
}

/** The reading of a contract with no keeper. */
const NO_KEEPER = { kind: 'no_model', message: 'the contract has no keeper, so no reading could start' } as const satisfies AgentFailure;

/** The reading once the run's budget is spent. */
const SPENT = { kind: 'budget', message: 'the run spent its dollar budget, so no reading could start' } as const satisfies AgentFailure;

/**
 * The keeper's reading as the gate's `Read`. Once the budget is spent the reading answers `unverified`, with the budget
 * as its failure. The gate's signal and the job's cancel both cancel the reading's agent job: one not yet started
 * never starts, and a running one stops, with what it spent counted.
 */
function buildRead({ models, work }: BuildReadInput): Read {
  const keeper = models.keepers.get(work.contract.name);

  return async function read({ clauses, signal, tree }: ReadInput): Promise<readonly (Decision | FailedDecision)[]> {
    if (keeper === undefined) {
      return failReading({ clauses, failure: NO_KEEPER });
    }

    if (models.budget.isSpent()) {
      return failReading({ clauses, failure: SPENT });
    }

    const cancel = AbortSignal.any([signal, work.ports.signal]);
    const reader = keeper;

    async function readKeeper(): Promise<readonly (Decision | FailedDecision)[]> {
      return await reader.check({ clauses, diff: null, failures: [], tree });
    }

    return await runCancellable({ run: readKeeper, signal: cancel });
  };
}

/** Input of `readCasesHash`. */
type ReadCasesHashInput = { readonly work: ClauseWork };

/** The hash of the clause's cases file and the trees it names, which the exam records. */
async function readCasesHash({ work }: ReadCasesHashInput): Promise<string> {
  const assets = readContractPath({ contract: work.contract, path: 'assets', root: work.ports.root });
  const hashed = await hashCases({ assets, clause: work.clause.id });

  return Option.getOrThrow(hashed);
}

/**
 * Examines the clause with the given checks, the real runner, the case inspector, the fixed suite when one is
 * configured, and the keeper's reading when a model is there.
 */
export async function runGate({ cases, checks, work }: RunGateInput): Promise<Examined> {
  const { clause, contract, gate, ports } = work;
  const casesHash = await readCasesHash({ work });
  const bytes = Buffer.from(clause.sentence, 'utf-8');
  const sentence = hashBytes({ bytes });
  const base = { cases, casesHash, checks, clause: clause.id, contract, inspectCase: gate.inspectCase, models: ports.settings.models, root: ports.root, runChecks: gate.runChecks, sentence };
  const suites = Option.map(gate.runSuite, (runSuite) => ({ runSuite }));
  const reads = Option.map(ports.models, (models) => ({ read: buildRead({ models, work }) }));
  const suite = Option.getOrElse(suites, () => ({}));
  const read = Option.getOrElse(reads, () => ({}));

  return await runGateExam({ ...base, ...suite, ...read });
}
