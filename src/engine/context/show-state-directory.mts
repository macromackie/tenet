/** Formatting a project context's state directory as shown on the wire. */
import { showProjectPath } from './show-project-path.mts';
import type { ProjectContext } from './types.mts';

/** Input of `showStateDirectory`. */
type ShowStateDirectoryInput = Readonly<{ context: ProjectContext }>;

/** Formats the project's state directory path as shown on the wire. */
export function showStateDirectory({ context }: ShowStateDirectoryInput): string {
  return showProjectPath({ path: context.project.state.path, root: context.project.root });
}
