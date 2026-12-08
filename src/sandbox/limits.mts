import type { Limits } from '../protocol/index.mts';

/** The default wall time of a check, in milliseconds. */
const DEFAULT_WALL_MS = 120_000;

/** The default memory limit of a check, in bytes (4 GiB). */
const DEFAULT_MEMORY_BYTES = 4_294_967_296;

/** The default output cap, in bytes (64 KiB). The tail is kept. */
const DEFAULT_OUTPUT_BYTES = 65_536;

/** The process limit. On Linux it counts every process of the user, so it is generous. */
export const MAX_PROCESSES = 4_096;

/** The open file limit. */
export const MAX_OPEN_FILES = 4_096;

/** The largest file a command may write, in bytes (4 GiB). It also bounds the raw output file. */
export const MAX_FILE_BYTES = 4_294_967_296;

/** The size of the private `/tmp` and home folders, in bytes (2 GiB). */
export const SCRATCH_BYTES = 2_147_483_648;

/** Limits with every default filled in. `cpuSeconds` stays absent unless asked for. */
export type ResolvedLimits = Readonly<{
  cpuSeconds?: number;
  memoryBytes: number;
  outputBytes: number;
  wallMs: number;
}>;

/** Input of limit resolution. */
type ResolveLimitsInput = Readonly<{ limits: Limits }>;

/** Fill in the default wall time, memory and output cap. */
export function resolveLimits({ limits }: ResolveLimitsInput): ResolvedLimits {
  const resolved = {
    memoryBytes: limits.memoryBytes ?? DEFAULT_MEMORY_BYTES,
    outputBytes: limits.outputBytes ?? DEFAULT_OUTPUT_BYTES,
    wallMs: limits.wallMs ?? DEFAULT_WALL_MS,
  };

  if (limits.cpuSeconds === undefined) {
    return resolved;
  }

  return { ...resolved, cpuSeconds: limits.cpuSeconds };
}
