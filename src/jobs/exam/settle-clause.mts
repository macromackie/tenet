/** Qualifies the keeper's reading exam of one clause when scripts did not settle it. */
import { Option } from 'effect';
import { runCancellable } from '../../agent/index.mts';
import { type Examined, type Read, type ReadInput, runReadingExam, type ScriptExam } from '../../gate/index.mts';
import type { AgentFailure, Decision, Event, FailedDecision } from '../../protocol/index.mts';
import type { Models } from '../ports/index.mts';
import { runTraced } from '../trace/index.mts';
import type { ClauseWork, ScreenedClause } from './types.mts';

/** Input of `settleClause`: the screened clause, final script exam result, and events so far. */
type SettleClauseInput = {
  readonly events: readonly Event[];
  readonly screened: ScreenedClause;
  readonly script: ScriptExam;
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

/** Input of `runReadingGate`. */
type RunReadingGateInput = Pick<SettleClauseInput, 'screened' | 'script' | 'work'>;

/** Qualifies the keeper's reading once on already-screened cases when a model is available. */
async function runReadingGate({ screened, script, work }: RunReadingGateInput): Promise<Examined> {
  const { clause, contract, ports } = work;

  if (Option.isNone(ports.models)) {
    return script.examined;
  }

  const read = buildRead({ models: ports.models.value, work });

  async function runReading(): Promise<Examined> {
    return await runReadingExam({
      answers: script.answers,
      casesHash: screened.casesHash,
      clause: clause.id,
      contract,
      models: ports.settings.models,
      read,
      root: ports.root,
      screened: screened.screened,
      selected: script.selected,
      sentence: screened.sentence,
    });
  }

  return await runTraced({
    attributes: { clause: clause.id, contract: contract.name },
    name: 'exam_reading',
    run: runReading,
  });
}

/** Qualifies reading once when scripts did not settle the clause and the job is not cancelled or wrapping up. */
export async function settleClause({ events, screened, script, work }: SettleClauseInput): Promise<{ readonly events: readonly Event[]; readonly examined: Examined }> {
  const isWrapUp = work.ports.isWrapUp?.() ?? false;

  if (script.examined.entry.settled_by === 'script' || work.ports.signal.aborted || isWrapUp) {
    return { events, examined: script.examined };
  }

  async function runReading(): Promise<Examined> {
    return await runReadingGate({ screened, script, work });
  }

  const read = await work.ports.capture({ run: runReading });

  return { events: [...events, ...read.events], examined: read.value };
}
