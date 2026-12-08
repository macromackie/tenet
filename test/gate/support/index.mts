/** Fakes and builders shared by the gate tests. */

export { buildCase } from './build-case.mts';
export { buildCasesFile } from './build-cases-file.mts';
export { buildCheck } from './build-check.mts';
export { buildContract } from './build-contract.mts';
export { buildExam } from './build-exam.mts';
export { buildFakeRead, type ReadingScript } from './build-fake-read.mts';
export { buildTimedRead, type TimedReading } from './build-timed-read.mts';
export { buildFakeSuite } from './build-fake-suite.mts';
export { buildFakeRunChecks, type ResultTable } from './build-fake-run-checks.mts';
export { buildInspectCase } from './build-inspect-case.mts';
export { buildReadingScript } from './build-reading-script.mts';
export { buildStandardCases } from './build-standard-cases.mts';
export { buildTable } from './build-table.mts';
export { readCaseName } from './read-case-name.mts';
export { readExam } from './read-exam.mts';
export { runExamScenario, type ExamScenario } from './run-exam-scenario.mts';
export { runGateExam } from './run-gate-exam.mts';
export { CATCHES_BUG, CLAUSE, FALSE_ALARM, LAX } from './constants.mts';
export { buildRandomRows } from './random/build-random-rows.mts';
export { drawStates } from './random/draw-states.mts';
export { runRandomScenarios, type RandomTrial } from './random/run-random-scenarios.mts';
