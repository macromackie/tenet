/** The contracts and keepers of an `improve` run as its rounds change them. */
import { Option } from 'effect';
import type { FoundCandidate } from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import type { Models, Ports } from '../../ports/index.mts';

/** Input of the `LoopState` constructor. `contracts` are every contract the run starts with, the fixed ones among them. */
type LoopStateInput = { readonly contracts: readonly Contract[]; readonly models: Models };

/** Input of `LoopState.listPassed` and `LoopState.takeReported`. */
type ListPassedInput = { readonly contract: Contract };

/** Input of `LoopState.keepReported`. */
type KeepReportedInput = { readonly candidates: readonly FoundCandidate[] };

/** Input of `takeReported`: the contract, as for `listPassed`. */
type TakeReportedInput = ListPassedInput;

/**
 * The newest version of each contract of the run, with the receipts its exams left, and keepers appointed for every
 * one of them. Saving a contract syncs the live keeper registry so only that contract's keeper updates while
 * unaffected keepers keep their live turn queue and check claims. It also holds the clauses a keeper reported failing
 * on today's code until the round's find step takes them.
 */
export class LoopState {
  readonly #contracts = new Map<string, Contract>();
  readonly #reportedCandidates = new Map<string, readonly FoundCandidate[]>();
  readonly #state: { models: Models };

  constructor({ contracts, models }: LoopStateInput) {
    for (const contract of contracts) {
      this.#contracts.set(contract.name, contract);
    }

    this.#state = { models: models.assignKeepers({ contracts }) };
  }

  /** The models with a keeper for every contract of the run. */
  get models(): Models {
    return this.#state.models;
  }

  /** Every contract of the run, newest versions, in the order they were first seen. */
  listContracts(): readonly Contract[] {
    return [...this.#contracts.values()];
  }

  /** The job's ports with this run's keepers. */
  readPorts(ports: Ports): Ports {
    return { ...ports, models: Option.some(this.#state.models) };
  }

  /** Holds candidates a keeper reported, by contract, for the find step of the round. */
  keepReported({ candidates }: KeepReportedInput): void {
    for (const candidate of candidates) {
      const { name } = candidate.contract;
      const held = this.#reportedCandidates.get(name) ?? [];

      this.#reportedCandidates.set(name, [...held, candidate]);
    }
  }

  /** The newest version of a contract, or the given one when the run has not seen it. */
  readContract(contract: Contract): Contract {
    return this.#contracts.get(contract.name) ?? contract;
  }

  /**
   * The ids of the contract's clauses whose newest exam passed, in document order: the ones the gate examined in this
   * run, and the ones that passed before. Only their keeper's verdicts count.
   */
  listPassed({ contract }: ListPassedInput): readonly string[] {
    const current = this.readContract(contract);
    const passed = current.clauses.filter((clause) => current.receipt?.clauses[clause.id]?.exam?.passed === true);

    return passed.map((clause) => clause.id);
  }

  /** The candidates a keeper reported for the contract since the last call, oldest first. */
  takeReported({ contract }: TakeReportedInput): readonly FoundCandidate[] {
    const held = this.#reportedCandidates.get(contract.name) ?? [];

    this.#reportedCandidates.delete(contract.name);

    return held;
  }

  /** Saves a new version of a contract and syncs the live keeper registry. */
  saveContract(contract: Contract): void {
    this.#contracts.set(contract.name, contract);

    const contracts = this.listContracts();

    this.#state.models = this.#state.models.assignKeepers({ contracts });
  }
}
