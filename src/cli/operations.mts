/** The seam between the CLI command layer and the Tenet engine. */
import type { Engine, OpenEngineInput } from '../engine/index.mts';

export type {
  Engine as EngineOperations,
  EngineEnvironment,
  OpenEngineInput,
  ProgressSink,
  ProgressUpdate,
} from '../engine/index.mts';

/** Opens the engine operations for one CLI run. */
export type OpenOperations = (input: OpenEngineInput) => Promise<Engine>;
