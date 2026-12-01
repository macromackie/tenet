/** One way to look at a view, so the same tests of what a view shows and hides run on every kind of view. */
import type { Edit } from '../../../protocol/index.mts';

/** The view a test asks for: the project root, the scope, and the case's edits or tree. */
export type ViewOptions = Readonly<{ edits?: readonly Edit[]; root: string; scope: string; stateDirectory?: string; tree?: string }>;

/** Input of a look at one path of a view. */
export type ViewPathInput = ViewOptions & Readonly<{ path: string }>;

/** Input of a run that writes in the view: a shell script, run at the project root. */
export type ViewScriptInput = ViewOptions & Readonly<{ script: string }>;

/**
 * A kind of view as a test sees it. `listFiles` lists every file and link, relative to the root and sorted. `readText`
 * reads a file, `readLink` a link's text and `readMtime` a file's time in seconds. `readFailure` gives the message of a
 * view that cannot be built. `writeAndRead` runs a script that may write, where the kind runs commands, and returns its
 * output. `isAvailable` says whether this kind of view runs on this machine.
 */
export type ViewDriver = Readonly<{
  canRunCommands: boolean;
  isAvailable: () => Promise<boolean>;
  listFiles: (input: ViewOptions) => Promise<readonly string[]>;
  name: string;
  readFailure: (input: ViewOptions) => Promise<string>;
  readLink: (input: ViewPathInput) => Promise<string>;
  readMtime: (input: ViewPathInput) => Promise<number>;
  readText: (input: ViewPathInput) => Promise<string>;
  writeAndRead: (input: ViewScriptInput) => Promise<string>;
}>;
