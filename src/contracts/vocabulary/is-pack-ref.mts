/** Validating `<pack>@<version>` references. */
import { isContractName } from './is-contract-name.mts';

/** Pack version pattern: ASCII letters, digits, and dots. */
const PACK_VERSION_PATTERN = /^[A-Za-z0-9.]+$/v;

/** Input of `isPackRef`. */
type IsPackRefInput = Readonly<{ value: string }>;

/** Tells whether `value` is a pack reference `<name>@<version>`. */
export function isPackRef({ value }: IsPackRefInput): boolean {
  const separator = value.indexOf('@');

  if (separator <= 0) {
    return false;
  }

  const name = value.slice(0, separator);
  const version = value.slice(separator + 1);

  return isContractName({ name }) && PACK_VERSION_PATTERN.test(version);
}
