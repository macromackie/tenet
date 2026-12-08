/** Checking whether a root-relative path is exempt from pack contracts (globally or for one named pack contract). */
import { Option } from 'effect';
import type { CompiledExemptions } from '../types.mts';
import { isPathExempt } from './is-path-exempt.mts';

/** Input of `isPackExempt`. */
type IsPackExemptInput = Readonly<{
  contract: Option.Option<string>;
  exemptions: CompiledExemptions;
  path: string;
}>;

/**
 * Tells whether `path` is exempt from pack contracts. When `contract` is `Option.some(name)`, also checks entries
 * scoped to that pack contract name.
 */
export function isPackExempt({ contract, exemptions, path }: IsPackExemptInput): boolean {
  if (isPathExempt({ exemptions, path })) {
    return true;
  }

  if (exemptions.packMatchers.some((match) => match({ path }))) {
    return true;
  }

  if (Option.isNone(contract)) {
    return false;
  }

  const scoped = exemptions.contractMatchers.get(contract.value);

  return scoped?.some((match) => match({ path })) ?? false;
}
