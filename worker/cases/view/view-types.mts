/** The shapes of a view: what a caller asks for, and the layers a case is laid out in. */
import type { Option } from 'effect';
import type { Edit } from '../../protocol/index.mts';

/**
 * Input of a view. `scope` is relative to `root`. `tree` is a folder, absolute or relative to `root`, whose content
 * replaces the content of the scope. `stateDirectory` is the run's state directory, absolute or relative to `root`.
 */
export type BuildViewInput = Readonly<{
  edits: readonly Edit[];
  root: string;
  scope: string;
  stateDirectory: string;
  tree: Option.Option<string>;
}>;

/** Asks whether an entry is left out. `path` is relative to the folder walked, written with `/`. */
export type SkipEntryInput = Readonly<{ name: string; path: string }>;

/** Says whether an entry is left out of a view. */
export type IsSkipped = (input: SkipEntryInput) => boolean;

/**
 * A case laid over the project, the way an overlay file system lays an upper folder over a lower one. The project is
 * the lower layer and is only read. `upper` holds the case's own files at their project paths: the edited files, the
 * tree, and the private contract folders of a state directory outside the project. `isSkipped` names the project
 * entries the view leaves out, and an entry is left out with everything under it. `directory` is the run's private folder,
 * which holds `upper` and whatever else the run needs, and `dispose` removes it.
 */
export type ViewLayers = Readonly<{
  directory: string;
  dispose: () => Promise<void>;
  isSkipped: IsSkipped;
  project: string;
  upper: string;
}>;

/**
 * Where the state directory is, relative to the root. `inside` is none when it lies outside the project, and `outside`
 * is then its absolute path.
 */
export type StatePlace = Readonly<{ inside: Option.Option<string>; outside: Option.Option<string> }>;
