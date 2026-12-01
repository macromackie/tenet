/** Types of the exam pipeline. */
import type { Clause, Contract } from '../../protocol/index.mts';
import type { GatePorts, Ports } from '../ports/index.mts';

/** The work on one clause's exam: its ports, its contract, the clause and the gate's ports for it. */
export type ClauseWork = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly gate: GatePorts;
  readonly ports: Ports;
};
