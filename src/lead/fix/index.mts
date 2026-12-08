/** The fix loop: the lead writes the smallest patch, keepers and the fixed suite accept it, and kept fixes become patch events. */
export { fixTargets } from './fix-targets.mts';
export type { FixContext, FixReport, FixTarget, ReadKeeperInput, RunFixedSuite, RunFixedSuiteInput, SuiteRun } from './types.mts';
