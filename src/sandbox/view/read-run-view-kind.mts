import { readContainerUser } from '../container/index.mts';
import type { ViewKind } from '../overlay/index.mts';
import type { SandboxSettings } from '../settings.mts';

/** Input of `readRunViewKind`: the kind the machine allows, the project root and the settings. */
type ReadRunViewKindInput = Readonly<{ kind: ViewKind; root: string; settings: SandboxSettings }>;

/**
 * The kind of view one run uses. In a container a check writes an overlay's project files only when its user owns the
 * project, so a run whose check runs as another user gets a copy it is handed.
 */
export async function readRunViewKind({ kind, root, settings }: ReadRunViewKindInput): Promise<ViewKind> {
  if (kind === 'copy' || settings.backend !== 'container') {
    return kind;
  }

  const user = await readContainerUser({ project: root });

  if (user.doesOwnProject) {
    return kind;
  }

  return 'copy';
}
