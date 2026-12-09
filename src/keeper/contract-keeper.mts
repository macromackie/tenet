/** The keeper of one contract. */
import type { AgentFailure, Answer, Contract, Decision, Keeper, Maintenance, ProposedCheck } from '../protocol/index.mts';
import { type KeeperContext, runAnswer, type RunAnswerInput, runCheck, type RunCheckInput, runMaintain, type RunMaintainInput, runSharpen, type RunSharpenInput } from './jobs/index.mts';
import { OPEN_TURN, StartQueue, type StartTurn } from './start-queue.mts';
import { CheckClaims, type QueryKeeper } from './tools/index.mts';
import type { CreateKeepersInput } from './types.mts';

/** Input of `ContractKeeper.answer`. */
type AnswerInput = Omit<RunAnswerInput, 'context'>;

/** Lists the neighbor contract names currently registered alongside `exclude`. */
type ListNeighbors = (input: { readonly exclude: string }) => readonly string[];

/** Input of the `ContractKeeper` constructor. */
type ContractKeeperInput = {
  readonly contract: Contract;
  readonly input: Omit<CreateKeepersInput, 'contracts'>;
  readonly listNeighbors: ListNeighbors;
  readonly queryKeeper: QueryKeeper;
};

/** Input of `ContractKeeper.updateContract`. */
type UpdateContractInput = { readonly contract: Contract };

/** Input of `runJob`, a job run in its turn: the job's context. */
type RunJobInput = { readonly context: KeeperContext };

/** Input of `ContractKeeper.#runInTurn`: a job given its context. */
type RunInTurnInput<Value> = { readonly runJob: (input: RunJobInput) => Promise<Value> };

/**
 * Runs the four jobs of one keeper. Top-level jobs take a limiter slot and a turn in the keeper's start order; an
 * answer a keeper asked for runs in the asker's slot, outside the order.
 */
export class ContractKeeper implements Keeper {
  readonly #base: Omit<KeeperContext, 'claims' | 'contract' | 'neighbors' | 'turn'>;
  readonly #claims = new CheckClaims();
  readonly #listNeighbors: ListNeighbors;
  readonly #starts = new StartQueue();
  readonly #state: { contract: Contract };

  constructor({ contract, input, listNeighbors, queryKeeper }: ContractKeeperInput) {
    this.#base = { ...input, queryKeeper };
    this.#listNeighbors = listNeighbors;
    this.#state = { contract };
  }

  /** The contract version currently held by this keeper. */
  get contract(): Contract {
    return this.#state.contract;
  }

  /** Replaces the contract version used by future jobs while preserving live turn order and check claims. */
  updateContract({ contract }: UpdateContractInput): void {
    this.#state.contract = contract;
  }

  /** Answers a question. A keeper's question takes no slot, so a check that asks cannot deadlock the limiter. */
  async answer({ from, question }: AnswerInput): Promise<Answer | AgentFailure> {
    async function runJob({ context }: RunJobInput): Promise<Answer | AgentFailure> {
      return await runAnswer({ context, from, question });
    }

    if (from === 'keeper') {
      const context = this.#buildContext(OPEN_TURN);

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

  #buildContext(turn: StartTurn): KeeperContext {
    const { contract } = this.#state;
    const neighbors = this.#listNeighbors({ exclude: contract.name });

    return { ...this.#base, claims: this.#claims, contract, neighbors, turn };
  }

  /**
   * Takes the job's turn at once, then runs it in a limiter slot. The limiter hands out slots in call order, so every
   * earlier turn already holds a slot and a job never waits on one that cannot start. The turn finishes when the job
   * ends, even when it ends before its agent job starts.
   */
  async #runInTurn<Value>({ runJob }: RunInTurnInput<Value>): Promise<Value> {
    const turn = this.#starts.take();
    const context = this.#buildContext(turn);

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
