/** Examining one clause of a test contract with sharpening on, on a fake keeper whose sharpen the test gives. */
import { runContractExams } from '../../../jobs/index.mts';
import type { Event } from '../../../protocol/index.mts';
import { buildCases } from './build-cases.mts';
import { buildExamineRequest } from './build-examine-request.mts';
import type { FakeScript } from './build-fake-models.mts';
import type { BuiltProject } from './build-project.mts';
import { openTestPorts } from './open-test-ports.mts';

/** Input of `runSharpenExam`. `listChecks` is the keeper's sharpen, and `stateDirectory` `.tenet/` of the project by default. */
export type RunSharpenExamInput = {
  readonly clause: string;
  readonly listChecks: NonNullable<FakeScript['listChecks']>;
  readonly project: BuiltProject;
  readonly stateDirectory?: string;
};

/** Examines the clause with its shared cases and sharpening on, and returns the job's events. */
export async function runSharpenExam({ clause, listChecks, project, stateDirectory = `${project.root}/.tenet` }: RunSharpenExamInput): Promise<readonly Event[]> {
  const { contract, root } = project;
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { [contract.name]: [clause] }, sharpen: true }, root, stateDirectory });
  const cases = buildCases({ clause });
  const { events, ports } = openTestPorts({ request, script: { cases, listChecks } });

  await runContractExams({ feedback: [], listedFirst: [], ports, selected: [{ contract, ids: [clause] }], shouldSharpen: true });

  return events;
}
