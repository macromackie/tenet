import type { ViewMount } from './mount-types.mts';

/** Input of `buildVolumeArguments`: the view, and the project's path, where the container sees it. */
type BuildVolumeArgumentsInput = Readonly<{ mount: ViewMount; project: string }>;

/**
 * The `docker run` arguments that show the view at the project's path. A copy is bound. An overlay is an anonymous
 * volume of the local driver, which the daemon mounts from the project and the case's upper layer when the container
 * starts, and removes with the container.
 */
export function buildVolumeArguments({ mount, project }: BuildVolumeArgumentsInput): readonly string[] {
  if (mount.kind === 'copy') {
    return ['--volume', `${mount.root}:${project}`];
  }

  const options = `lowerdir=${mount.lower},upperdir=${mount.upper},workdir=${mount.work}`;
  const fields = ['type=volume', `dst=${project}`, 'volume-driver=local', 'volume-opt=type=overlay', 'volume-opt=device=overlay'];

  return ['--mount', [...fields, `"volume-opt=o=${options}"`].join(',')];
}
