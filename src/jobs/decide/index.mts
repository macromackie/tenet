/** The decision pipeline of `check`: scripts first, a keeper only where a script cannot settle a clause. */
export { buildVerdict } from './build-verdict.mts';
export { decideContracts } from './decide-contracts.mts';
export { listClauseEvents } from './list-clause-events.mts';
export { readContractVerdicts } from './read-contract-verdicts.mts';
export type { Verdict } from './types.mts';
