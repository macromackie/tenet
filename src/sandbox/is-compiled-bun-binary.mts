import { basename } from 'node:path';
import { execPath as processExecPath } from 'node:process';

/** Executable base names of standalone JavaScript runtimes, as opposed to compiled Bun single-binaries. */
const PLAIN_INTERPRETERS: ReadonlySet<string> = new Set(['bun', 'bun.exe', 'bunx', 'bunx.exe', 'node', 'node.exe']);

/** Input of `isCompiledBunBinary`. Defaults to the live process runtime and executable path. */
type IsCompiledBunBinaryInput = Readonly<{ execPath?: string; isBun?: boolean }>;

/** Whether the current process is executing under Bun. */
export const IS_BUN_RUNTIME = Object.hasOwn(globalThis, 'Bun');

/**
 * Says whether the current process is a compiled Bun single-file executable rather than plain `bun` or `node`.
 */
export function isCompiledBunBinary({
  execPath = processExecPath,
  isBun = IS_BUN_RUNTIME,
}: IsCompiledBunBinaryInput = {}): boolean {
  if (!isBun || execPath.length === 0) {
    return false;
  }

  const name = basename(execPath).toLowerCase();

  return !PLAIN_INTERPRETERS.has(name);
}
