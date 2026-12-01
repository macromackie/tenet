/** Helpers shared by the red team tests. */
export { buildGateExam, type BuildGateExamInput } from './build-gate-exam.mts';
export { buildRealRunChecks, type BuildRealRunChecksInput } from './build-real-run-checks.mts';
export { buildTableRunner, type BuildTableRunnerInput, type ResultRows } from './build-table-runner.mts';
export { buildTestContract, type BuildTestContractInput } from './build-test-contract.mts';
export { runSandboxExam, type RunSandboxExamInput } from './run-sandbox-exam.mts';
export { makeNestedProject, type MakeNestedProjectInput, type NestedProject } from './make-nested-project.mts';
export { BUG_EDIT, CASES_PATH, CATCHES_BUG, CLAUSE, REFUNDS_CASES, REFUNDS_PATH, REFUNDS_SOURCE, REWRITE_EDIT } from './refunds-project.mts';
