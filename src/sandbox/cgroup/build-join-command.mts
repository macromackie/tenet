import type { Cgroup } from './cgroup-types.mts';

/** Input of `buildJoinCommand`: the group to join and the command to start in it. */
type BuildJoinCommandInput = Readonly<{ cgroup: Cgroup; commandArguments: readonly string[]; file: string }>;

/** A host command line. */
type JoinCommand = Readonly<{ commandArguments: readonly string[]; file: string }>;

/**
 * Writes its own pid to each `cgroup.procs` file it is given, then becomes the command, so the command and all it
 * starts are in the group from their first instruction. A failed join exits before the command starts.
 */
const JOIN_SCRIPT = 'n=$1; shift; while [ "$n" -gt 0 ]; do echo $$ > "$1" || exit 125; shift; n=$((n-1)); done; exec "$@"';

/** Wrap a command so it starts inside the group. */
export function buildJoinCommand({ commandArguments, cgroup, file }: BuildJoinCommandInput): JoinCommand {
  const count = String(cgroup.procs.length);

  return { commandArguments: ['-c', JOIN_SCRIPT, 'tenet-cgroup', count, ...cgroup.procs, file, ...commandArguments], file: '/bin/sh' };
}
