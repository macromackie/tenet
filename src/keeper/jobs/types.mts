/** What every keeper job needs: the factory's input, its own contract and a way to ask its neighbors. */
import type { Contract } from '../../protocol/index.mts';
import type { StartTurn } from '../start-queue.mts';
import type { CheckClaims, QueryKeeper } from '../tools/index.mts';
import type { CreateKeepersInput } from '../types.mts';

/** The context of one keeper job. `turn` is the job's place in the order its keeper's agent jobs start. */
export type KeeperContext = Omit<CreateKeepersInput, 'contracts'> & {
  /** Which job wrote each check file in this run. */
  readonly claims: CheckClaims;
  readonly contract: Contract;
  /** The other contracts of the request, which `ask` may name. */
  readonly neighbors: readonly string[];
  readonly queryKeeper: QueryKeeper;
  readonly turn: StartTurn;
};
