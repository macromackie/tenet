/** Context types representing an opened project or a project that failed to open. */
import type {
  CompiledExemptions,
  Config,
  ContractProblem,
  Project,
  ProjectInventory,
  Settings,
} from '../../contracts/index.mts';
import type { EngineEnvironment, JobRunner } from '../types.mts';

/** A project whose settings or discovery failed, so every command returns a `document` failure report. */
export type BrokenContext = Readonly<{
  kind: 'broken';
  problem: ContractProblem;
  root: string;
}>;

/** An opened project: its root, state directory, settings, exemptions, and loaded contracts. */
export type ProjectContext = Readonly<{
  config: Config;
  environment: EngineEnvironment;
  exempt: CompiledExemptions;
  kind: 'ready';
  loaded: ProjectInventory;
  project: Project;
  runner: JobRunner;
  settings: Settings;
  start: string;
}>;

/** Result of opening a project: either ready or broken. */
export type OpenedProject = BrokenContext | ProjectContext;
