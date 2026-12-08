/** What every step of an `improve` round runs on. */
import type { Option } from 'effect';
import type { ContractHome, KindPiece, LeadPorts } from '../../../lead/index.mts';
import type { SuiteReport } from '../../../protocol/index.mts';
import type { Ports } from '../../ports/index.mts';
import type { LoopState } from './loop-state.mts';

/**
 * The context of the steps. `files` is every project file, `home` decides where a drafted contract lives, `order` the
 * surveyed pieces, and `readSuite`
 * what the fixed suite says on today's code, none without a suite. The suite runs once per job, because the worker
 * never changes project source: kept fixes reach the tree through the CLI.
 */
export type LoopContext = {
  readonly files: readonly string[];
  readonly home: ContractHome;
  readonly lead: LeadPorts;
  readonly order: readonly KindPiece[];
  readonly ports: Ports;
  readonly readSuite: () => Promise<Option.Option<SuiteReport>>;
  readonly state: LoopState;
};
