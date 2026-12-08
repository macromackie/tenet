/** Configuration and resolved-settings types for `tenet.toml`. */
import type { Option } from 'effect';
import type { Reshape } from '../vocabulary/index.mts';

/** The `[budget]` table of `tenet.toml`. */
export type BudgetConfig = Readonly<{ usd: number }>;

/** A path that no contract governs, and why. */
export type Exempt = Readonly<{ path: string; reason: string }>;

/** One `[[pack.exempt]]` entry: a path exempted from all pack contracts or from one named pack contract. */
export type PackExempt = Readonly<{
  contract: Option.Option<string>;
  path: string;
  reason: string;
}>;

/** The `[pack]` table of `tenet.toml`. */
export type PackConfig = Readonly<{
  exempt: readonly PackExempt[];
  uses: Option.Option<readonly string[]>;
}>;

/** The `[models]` table of `tenet.toml`. */
export type ModelsConfig = Readonly<{
  examiner: Option.Option<string>;
  keeper: Option.Option<string>;
  lead: Option.Option<string>;
}>;

/** The resolved model id of each agent role. */
export type Models = Readonly<{
  examiner: string;
  keeper: string;
  lead: string;
}>;

/** The names and paths that must not change: every file (`"all"`), or matching globs. */
export type Surface = 'all' | readonly string[];

/** What a fix must keep: a passing suite command, an unchanged surface, and how far it may reshape code. */
export type Fixed = Readonly<{
  reshape: Option.Option<Reshape>;
  suite: Option.Option<string>;
  surface: Option.Option<Surface>;
}>;

/** `tenet.toml` as it is written. Every table and key is optional. */
export type Config = Readonly<{
  budget: Option.Option<BudgetConfig>;
  exempt: readonly Exempt[];
  fixed: Option.Option<Fixed>;
  models: Option.Option<ModelsConfig>;
  pack: Option.Option<PackConfig>;
}>;

/**
 * What the caller passes over `tenet.toml`: the `--budget` and `--private` flags, and model ids read from
 * `TENET_KEEPER_MODEL`, `TENET_LEAD_MODEL`, and `TENET_EXAMINER_MODEL`.
 */
export type Overrides = Readonly<{
  budgetUsd: Option.Option<number>;
  examiner: Option.Option<string>;
  isPrivate: boolean;
  keeper: Option.Option<string>;
  lead: Option.Option<string>;
  timeLimitSeconds?: number;
}>;

/** Predicate matching one normalized `/`-separated path against a compiled glob pattern. */
export type PathMatcher = (input: Readonly<{ path: string }>) => boolean;

/** Validated `governs` globs of a contract. */
export type CompiledGoverns = Readonly<{
  contractsMatchers: readonly PathMatcher[];
  excludeMatchers: readonly PathMatcher[];
  globs: readonly string[];
  hasInclusions: boolean;
  includeMatchers: readonly PathMatcher[];
}>;

/** Validated exemptions of `tenet.toml`. */
export type CompiledExemptions = Readonly<{
  contractMatchers: ReadonlyMap<string, readonly PathMatcher[]>;
  packMatchers: readonly PathMatcher[];
  pathMatchers: readonly PathMatcher[];
}>;
