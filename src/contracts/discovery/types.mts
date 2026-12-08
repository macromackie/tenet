/** Types for local state layout, project discovery, and loaded contract inventories. */
import type { Contract, ContractProblem } from '../vocabulary/index.mts';

/** The project's state directory on disk. Everything inside it is local and safe to delete. */
export type StateDirectory = Readonly<{
  path: string;
}>;

/** Where contracts are discovered from: project root, state directory, and whether `--private` is enabled. */
export type Project = Readonly<{
  isPrivate: boolean;
  root: string;
  state: StateDirectory;
}>;

/** What discovery found: loaded contracts in canonical order, located problems, and project files. */
export type ProjectInventory = Readonly<{
  contracts: readonly Contract[];
  files: readonly string[];
  problems: readonly ContractProblem[];
}>;

/** One discovered `CONTRACT.md` candidate on disk before parsing. */
export type ContractCandidate = Readonly<{
  directory: string;
  disk: string;
  scope: string;
}>;
