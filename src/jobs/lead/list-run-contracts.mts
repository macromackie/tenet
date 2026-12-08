/** Every contract a lead job holds: the ones on disk and the fixed ones. */
import { buildFixedContracts, type ContractHome } from '../../lead/index.mts';
import type { Contract } from '../../protocol/index.mts';
import type { Ports } from '../ports/index.mts';

/** Input of `listRunContracts`. `contracts` are the request's, and `files` every project file. */
type ListRunContractsInput = {
  readonly contracts: readonly Contract[];
  readonly files: readonly string[];
  readonly home: ContractHome;
  readonly ports: Ports;
};

/** The request's contracts, then the fixed ones the settings state, which are held in memory and never written. */
export async function listRunContracts({ contracts, files, home, ports }: ListRunContractsInput): Promise<readonly Contract[]> {
  const fixed = await buildFixedContracts({ files, home, settings: ports.settings });

  return [...contracts, ...fixed.contracts];
}
