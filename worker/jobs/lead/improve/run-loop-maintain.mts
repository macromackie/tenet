/** The keeper's maintain job in an `improve` round, which leaves no check file that the gate has not examined. */
import { readAssetHashes, readContractPath } from '../../../cases/index.mts';
import type { AgentFailure, Contract, Event, Keeper, Maintenance } from '../../../protocol/index.mts';
import { removeUnneededChecks } from '../../exam/index.mts';
import type { Ports } from '../../ports/index.mts';

/** Input of `runLoopMaintain`. `reason` is why the contract needs maintenance. */
type RunLoopMaintainInput = {
  readonly contract: Contract;
  readonly keeper: Keeper;
  readonly ports: Ports;
  readonly reason: 'clause_changed' | 'code_moved';
};

/**
 * What the maintain left: what the keeper updated or why it failed, its events without the files removed, and the hash
 * of each check file before it ran.
 */
type LoopMaintained = {
  readonly events: readonly Event[];
  readonly maintained: AgentFailure | Maintenance;
  readonly previousHashes: ReadonlyMap<string, string>;
};

/**
 * Runs the keeper's maintain job with its events held. A check file the keeper writes is only a proposal until the
 * gate has examined it, and no exam takes a maintain's proposals, so each check file it wrote that did not exist
 * before is removed, whether the job submitted or failed: no receipt entry would name it. A file it rewrote stays, and
 * the caller examines again every clause whose entry it left stale.
 */
export async function runLoopMaintain({ contract, keeper, ports, reason }: RunLoopMaintainInput): Promise<LoopMaintained> {
  const assets = readContractPath({ contract, path: 'assets', root: ports.root });
  const previousHashes = await readAssetHashes({ assets, folders: ['checks'] });

  async function runMaintain(): Promise<AgentFailure | Maintenance> {
    return await keeper.maintain({ diff: null, reason });
  }

  const captured = await ports.capture({ run: runMaintain });
  const existing = previousHashes.keys();
  const existingPaths = new Set(existing);
  const neededPaths = new Set<string>();
  const events = await removeUnneededChecks({ contract, events: captured.events, existingPaths, neededPaths, root: ports.root });

  return { events, maintained: captured.value, previousHashes };
}
