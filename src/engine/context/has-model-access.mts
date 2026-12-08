/** Checking whether a project context has model access (API key or replay directory). */
import type { ProjectContext } from './types.mts';

/** Input of `hasModelAccess`. */
type HasModelAccessInput = Readonly<{ context: ProjectContext }>;

/** Tells whether a job may call a model (an API key is set or a replay folder is configured). */
export function hasModelAccess({ context }: HasModelAccessInput): boolean {
  const { hasModelKey, replay } = context.environment;

  if (hasModelKey) {
    return true;
  }

  return replay !== undefined && replay.length > 0;
}
