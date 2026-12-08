/** Checking whether a root-relative path is exempt from every contract. */
import type { CompiledExemptions } from '../types.mts';

/** Input of `isPathExempt`. */
type IsPathExemptInput = Readonly<{ exemptions: CompiledExemptions; path: string }>;

/** Tells whether the root-relative `path` is exempt from every contract. */
export function isPathExempt({ exemptions, path }: IsPathExemptInput): boolean {
  return exemptions.pathMatchers.some((match) => match({ path }));
}
