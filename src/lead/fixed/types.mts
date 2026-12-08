/** Types of the fixed contracts. */

import type { Option } from 'effect';
import type { Contract, Settings } from '../../protocol/index.mts';
import type { ContractHome } from '../survey/index.mts';

/** Input of `buildFixedContracts`. `files` is every project file, relative to the root of `home`. */
export type BuildFixedContractsInput = {
  readonly files: readonly string[];
  readonly home: ContractHome;
  readonly settings: Settings;
};

/**
 * What the surface checks hold, counted at the start of the run: the paths that must exist, the distinct shared
 * names, and the pairs of a file and a shared name that file must keep.
 */
export type SurfaceReport = {
  readonly checks: number;
  readonly names: number;
  readonly pairs: number;
  readonly paths: number;
};

/** The fixed contracts of the run, held in memory and never written, and what the surface checks hold. */
export type FixedContracts = { readonly contracts: readonly Contract[]; readonly surface: Option.Option<SurfaceReport> };
