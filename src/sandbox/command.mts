import type { Option } from 'effect';
import type { Cgroup } from './cgroup/index.mts';
import type { ResolvedLimits } from './limits.mts';
import type { ViewMount } from './overlay/index.mts';
import type { SandboxSettings } from './settings.mts';

/** A host command, as the process runner starts it. */
export type { SandboxCommand } from './process/index.mts';

/** The name of the list of governed files in the command's temporary folder, which `TENET_FILES` names. */
export const FILES_LIST = 'tenet-files.txt';

/**
 * What a backend needs to build its command. `projectRoot` is the real project root, which is also where Linux and
 * the container show the view. `view` is the copy or overlay to show there, `scratch` a private host folder for the
 * run, and
 * `cwd` is relative to the project root. `cgroup` is the run's control group on Linux, when the worker could make one.
 * `filesList` is the host path of the list of governed files, which lies in `scratch/tmp` and never in the view.
 */
export type CommandPlan = Readonly<{
  argv: readonly string[];
  cgroup: Option.Option<Cgroup>;
  cwd: string;
  env: Readonly<Record<string, string>>;
  filesList: Option.Option<string>;
  limits: ResolvedLimits;
  projectRoot: string;
  readableFiles: readonly string[];
  scratch: string;
  settings: SandboxSettings;
  view: ViewMount;
}>;

/**
 * The variables every sandboxed command gets, before the caller's own. `temporaryFolder` is the temporary folder as the command
 * sees it, and `filesList` says whether a list of governed files lies there.
 */
export type BuildBaseEnvInput = Readonly<{ filesList: Option.Option<string>; home: string; path: string; temporaryFolder: string }>;
