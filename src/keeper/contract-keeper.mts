/** The keeper of one contract. */
import type { AgentFailure, Answer, Contract, Decision, Keeper, Maintenance, ProposedCheck } from '../protocol/index.mts';
import { type KeeperContext, runAnswer, type RunAnswerInput, runCheck, type RunCheckInput, runMaintain, type RunMaintainInput, runSharpen, type RunSharpenInput } from './jobs/index.mts';
import { OPEN_TURN, StartQueue } from './start-queue.mts';
import { CheckClaims, type QueryKeeper } from './tools/index.mts';
import type { CreateKeepersInput } from './types.mts';

/** Input of `ContractKeeper.answer`. */
type AnswerInput = Omit<RunAnswerInput, 'context'>;

/** Input of the `ContractKeeper` constructor. */
type ContractKeeperInput = { readonly contract: Contract; readonly input: CreateKeepersInput; readonly queryKeeper: QueryKeeper };

/** Input of `runJob`, a job run in its turn: the job's context. */
type RunJobInput = { readonly context: KeeperContext };

/** Input of `ContractKeeper.#runInTurn`: a job given its context. */
type RunInTurnInput<Value> = { readonly runJob: (input: RunJobInput) => Promise<Value> };

/**
 * Runs the four jobs of one keeper. Top-level jobs take a limiter slot and a turn in the keeper's start order; an
 * answer a keeper asked for runs in the asker's slot, outside the order.
 */
export class ContractKeeper implements Keeper {
  readonly #context: Omit<KeeperContext, 'turn'>;
  readonly #starts = new StartQueue();

  constructor({ contract, input, queryKeeper }: ContractKeeperInput) {
    const others = input.contracts.filter((other) => other.name !== contract.name);
    const neighbors = others.map((other) => other.name);
    const claims = new CheckClaims();

    this.#context = { ...input, claims, contract, neighbors, queryKeeper };
  }

  /** Answers a question. A keeper's question takes no slot, so a check that asks cannot deadlock the limiter. */
  async answer({ from, question }: AnswerInput): Promise<Answer | AgentFailure> {
    async function runJob({ context }: RunJobInput): Promise<Answer | AgentFailure> {
      return await runAnswer({ context, from, question });
    }

    if (from === 'keeper') {
      const context = { ...this.#context, turn: OPEN_TURN };

      return await runJob({ context });
    }

    return await this.#runInTurn({ runJob });
  }

  /** Decides the asked clauses on one tree. */
  async check(job: Omit<RunCheckInput, 'context'>): Promise<readonly Decision[]> {
    async function runJob({ context }: RunJobInput): Promise<readonly Decision[]> {
      return await runCheck({ ...job, context });
    }

    return await this.#runInTurn({ runJob });
  }

  // ast-grep-ignore: function-verbs-typescript -- The method is named for the keeper job it runs.
  async maintain(job: Omit<RunMaintainInput, 'context'>): Promise<AgentFailure | Maintenance> {
    async function runJob({ context }: RunJobInput): Promise<AgentFailure | Maintenance> {
      return await runMaintain({ ...job, context });
    }

    return await this.#runInTurn({ runJob });
  }

  // ast-grep-ignore: function-verbs-typescript -- The method is named for the keeper job it runs.
  async sharpen(job: Omit<RunSharpenInput, 'context'>): Promise<AgentFailure | readonly ProposedCheck[]> {
    async function runJob({ context }: RunJobInput): Promise<AgentFailure | readonly ProposedCheck[]> {
      return await runSharpen({ ...job, context });
    }

    return await this.#runInTurn({ runJob });
  }

  /**
   * Takes the job's turn at once, then runs it in a limiter slot. The limiter hands out slots in call order, so every
   * earlier turn already holds a slot and a job never waits on one that cannot start. The turn finishes when the job
   * ends, even when it ends before its agent job starts.
   */
  async #runInTurn<Value>({ runJob }: RunInTurnInput<Value>): Promise<Value> {
    const turn = this.#starts.take();
    const context = { ...this.#context, turn };

    async function runTask(): Promise<Value> {
      return await runJob({ context });
    }

    try {
      return await context.limiter.run({ runTask });
    } finally {
      turn.finishTurn();
    }
  }
}
