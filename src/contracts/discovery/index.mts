/** Project file discovery, governed-file resolution, state directory layout, and full contract loading. */
export { buildContractDirectory } from './build-contract-directory.mts';
export { PRIVATE_DIRECTORY, STATE_DIRECTORY } from './constants.mts';
export { findContractScope } from './find-scope.mts';
export { listProjectGovernedFiles } from './governed.mts';
export { type IgnoreRule, isIgnoredByRules, parseGitignore } from './ignore/index.mts';
export { listProjectFiles } from './list-files.mts';
export { readProjectContracts } from './read-contracts.mts';
export {
  buildPrivateContractPath,
  buildPrivatePath,
  buildVerdictsPath,
  formatRelativePath,
  prepareStateDirectory,
  resolveStateDirectory,
} from './state/index.mts';
export type { ContractCandidate, Project, ProjectInventory, StateDirectory } from './types.mts';
