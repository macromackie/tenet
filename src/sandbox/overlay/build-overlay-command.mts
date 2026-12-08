import type { ViewMount } from './mount-types.mts';

/** The util-linux tool that starts a program in new namespaces. */
const UNSHARE = '/usr/bin/unshare';

/** Mounts the overlay, then becomes the command. A failed mount exits before the command starts. */
const MOUNT_SCRIPT = 'mount -t overlay overlay -o "$1" "$2" || exit 125; shift 2; exec "$@"';

/** Input of `buildOverlayCommand`: the command, and the view it runs on. */
type BuildOverlayCommandInput = Readonly<{ commandArguments: readonly string[]; file: string; mount: ViewMount }>;

/** A host command line. */
type OverlayCommand = Readonly<{ commandArguments: readonly string[]; file: string }>;

/**
 * Wrap a command so it starts in a new user and mount namespace in which the overlay is mounted at `merged`. The mount
 * belongs to that namespace alone, so it is gone when the command's last process ends, whatever ended it. A copy needs
 * no wrapping.
 */
export function buildOverlayCommand({ commandArguments, file, mount }: BuildOverlayCommandInput): OverlayCommand {
  if (mount.kind === 'copy') {
    return { commandArguments, file };
  }

  const options = `lowerdir=${mount.lower},upperdir=${mount.upper},workdir=${mount.work},userxattr`;
  const wrapper = ['--user', '--map-root-user', '--mount', '/bin/sh', '-c', MOUNT_SCRIPT, 'tenet-view', options, mount.merged];

  return { commandArguments: [...wrapper, file, ...commandArguments], file: UNSHARE };
}
