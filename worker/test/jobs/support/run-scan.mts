/** Running a `scan` job on a test project whose one file the contract on disk governs, on fake models. */
import type { TestContext } from 'node:test';
import { Option } from 'effect';
import { scanProject } from '../../../jobs/index.mts';
import type { Contract, Request } from '../../../protocol/index.mts';
import { answerSurvey } from './answer-survey.mts';
import type { FakeScript } from './build-fake-models.mts';
import { buildPackContract } from './build-pack-contract.mts';
import { type BuiltProject, buildProject, type ClauseSpec } from './build-project.mts';
import { SETTINGS } from './build-request.mts';
import { openTestPorts, type TestPorts } from './open-test-ports.mts';

/** The one project file. */
const FILES = { 'src/value.txt': 'ok\n' } as const;

/** Input of a test's keeper script, which is given the project once it exists. */
export type ScriptInput = { readonly project: BuiltProject };

/**
 * Input of `runScan`. `readScript` gives the fakes; with `isOwnedByPack` sync owns the contract. `change` changes the
 * project's files after its receipt was built and before the scan.
 */
export type RunScanInput = {
  readonly change?: (input: ScriptInput) => Promise<void>;
  readonly clauses: readonly ClauseSpec[];
  readonly context: TestContext;
  readonly isOwnedByPack?: boolean;
  readonly readScript: (input: ScriptInput) => FakeScript;
};

/** Changes nothing. */
async function changeNothing(): Promise<void> {
  await Promise.resolve();
}

/** Input of `readScannedContract`. */
type ReadScannedContractInput = ScriptInput & { readonly isOwnedByPack: boolean };

/** The contract the scan gets: as built, or as a pack shipped it. */
function readScannedContract({ isOwnedByPack, project }: ReadScannedContractInput): Contract {
  const { contract } = project;

  if (!isOwnedByPack) {
    return contract;
  }

  return buildPackContract({ contract });
}

/** Scans the whole project and returns the events and the calls the fakes received. */
export async function runScan({ change = changeNothing, clauses, context, isOwnedByPack = false, readScript }: RunScanInput): Promise<TestPorts> {
  const project = await buildProject({ clauses, context, files: FILES });

  await change({ project });

  const contract = readScannedContract({ isOwnedByPack, project });
  const request: Request<'scan'> = { contracts: [contract], job: 'scan', payload: { files: Object.keys(FILES), paths: [] }, protocol: 1, root: project.root, settings: SETTINGS, state_dir: `${project.root}/.tenet` };
  const script = readScript({ project });
  const opened = openTestPorts({ request, script });
  const lead = { emit: opened.ports.emit, model: SETTINGS.models.lead, runAgent: answerSurvey, tools: [opened.ports.lead.read] };
  const models = Option.getOrThrow(opened.ports.models);

  await scanProject({ home: { isPrivate: false, root: project.root, stateDirectory: request.state_dir }, lead, models, ports: opened.ports, request });

  return opened;
}
