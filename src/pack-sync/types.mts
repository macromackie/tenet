/** Types and tagged errors of embedded packs, pack sync configuration, and sync outcomes. */
import { Data, type Option } from 'effect';
import type { CasesFile, Receipt } from '../protocol/index.mts';

/** One file of a pack, as the build embeds it. */
export type PackFile = {
  readonly bytes: Uint8Array;
  readonly path: string;
};

/** One problem found while loading a pack or syncing packs into a project. */
export type PackProblem = {
  readonly help?: string;
  readonly line?: number;
  readonly message: string;
  readonly path: string;
};

/** Tagged error raised when a pack is malformed or pack sync fails before writing. */
export class PackSyncError extends Data.TaggedError('PackSyncError')<{
  readonly message: string;
  readonly problem: PackProblem;
}> {}

/** One `[[pack.exempt]]` entry of `tenet.toml`. */
export type PackExempt = {
  readonly contract?: string;
  readonly path: string;
  readonly reason: string;
};

/** The `[pack]` table of `tenet.toml`. */
export type PackConfig = {
  readonly exempt: readonly PackExempt[];
  readonly uses?: readonly string[];
};

/** Configuration read from `tenet.toml` that pack sync needs. */
export type SyncConfig = {
  readonly exempt: readonly string[];
  readonly pack?: PackConfig;
};

/** One contract already present in the project before sync runs. */
export type ExistingContract = {
  readonly directory: string;
  readonly document: string;
  readonly name: string;
  readonly notes?: string;
  readonly pack?: string;
  readonly receipt?: Receipt;
};

/** What one sync did to `tenet.toml`. */
export type ConfigChange = 'created' | 'unchanged' | 'updated';

/** One unedited pack contract that sync removed. */
export type RemovedContract = {
  readonly name: string;
  readonly notes?: string;
};

/** What one sync did, by contract name. Every list is sorted. */
export type PackSync = {
  readonly added: readonly string[];
  readonly config: ConfigChange;
  readonly configured: readonly string[];
  readonly kept: readonly string[];
  readonly removed: readonly RemovedContract[];
  readonly updated: readonly string[];
};

/** Input of `syncPacks` and `Catalog.sync`. */
export type PackSyncInput = {
  readonly config?: SyncConfig;
  readonly contracts?: readonly ExistingContract[];
  readonly files: readonly string[];
  readonly isPrivate?: boolean;
  readonly privateRoot?: string;
  readonly root: string;
};

/** One validated contract as a pack ships it. */
export type PackContract = {
  readonly assets: ReadonlyMap<string, Uint8Array>;
  readonly cases: readonly CasesFile[];
  readonly document: string;
  readonly governs: readonly string[];
  readonly name: string;
  readonly receipt: Option.Option<Receipt>;
};

/** One validated pack: its manifest metadata, `detect` globs, and contracts sorted by name. */
export type Pack = {
  readonly contracts: readonly PackContract[];
  readonly detect: readonly string[];
  readonly name: string;
  readonly version: string;
};

/** Whether a file write or removal changed disk contents. */
export type FileChange = 'changed' | 'unchanged';
