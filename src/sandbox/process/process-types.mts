import type { ChildProcess } from 'node:child_process';
import type { Option } from 'effect';

/**
 * A process to start on the host. `hasStatusFd` asks for a pipe on fd 3 where bubblewrap reports whether the command
 * started. `stop` is a host command that ends the run when killing the process group is not enough. `viewRoot` is set
 * when the backend runs on a copy outside the project path so output paths map back to the project root.
 */
export type SandboxCommand = Readonly<{
  commandArguments: readonly string[];
  cwd?: string;
  env: Readonly<Record<string, string>>;
  file: string;
  hasStatusFd: boolean;
  stop?: readonly string[];
  viewRoot?: string;
}>;

/** A started host process: its handle, its exit code to come (none when the process left none), and what bubblewrap reported on fd 3. */
export type Running = Readonly<{ child: ChildProcess; exit: Promise<Option.Option<number>>; status: Promise<string> }>;
