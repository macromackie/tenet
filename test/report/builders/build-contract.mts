/** Builds a `ContractReport` fixture for tests. */
import type { ClauseReport, ContractReport, Kind } from 'tenet/report';

/** Input of `buildContract`. */
type BuildContractInput = {
  readonly clauses: readonly ClauseReport[];
  readonly kind: Kind;
  readonly name: string;
};

/** Builds a `ContractReport` located at `packages/<name>/.contracts/<name>`. */
export function buildContract({ clauses, kind, name }: BuildContractInput): ContractReport {
  return { clauses, dir: `packages/${name}/.contracts/${name}`, kind, name };
}
