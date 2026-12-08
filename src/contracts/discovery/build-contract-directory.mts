/** Computing the wire directory path (`dir`) of a contract in tree mode or `--private` mode. */
import { CONTRACTS_DIRECTORY } from '../settings/index.mts';
import { buildPrivateContractPath, formatRelativePath } from './state/index.mts';
import type { Project } from './types.mts';

/** Input of `buildContractDirectory`. */
type BuildContractDirectoryInput = Readonly<{
  name: string;
  project: Project;
  scope: string;
}>;

/**
 * Returns where contract `name` of `scope` lives as the wire `dir` field: `<scope>/.contracts/<name>` in tree mode,
 * or `<state>/private/<scope>/.contracts/<name>` in `--private` mode.
 */
export function buildContractDirectory({ name, project, scope }: BuildContractDirectoryInput): string {
  if (project.isPrivate) {
    const privatePath = buildPrivateContractPath({ name, scope, state: project.state });

    return formatRelativePath({ path: privatePath, root: project.root });
  }

  if (scope.length === 0) {
    return `${CONTRACTS_DIRECTORY}/${name}`;
  }

  return `${scope}/${CONTRACTS_DIRECTORY}/${name}`;
}
