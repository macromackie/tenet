/**
 * A control group made for one run. `dirs` are the folders made for it, one per hierarchy, and a process joins it by
 * writing its pid to each of `procs`. `counters` name the event counts that rise when the kernel enforces a limit.
 */
export type Cgroup = Readonly<{ counters: readonly Counter[]; dirs: readonly string[]; procs: readonly string[] }>;

/** One event count: the line `key <n>` of `file`. */
export type Counter = Readonly<{ file: string; key: string }>;

/** The limits a run's control group enforces. */
export type CgroupLimits = Readonly<{ memoryBytes: number; processes: number }>;

/**
 * The folder of the worker's own control group, by hierarchy: `memory` and `pids` for version 1 and the empty
 * string for the unified version 2 hierarchy.
 */
export type CgroupPlaces = ReadonlyMap<string, string>;
