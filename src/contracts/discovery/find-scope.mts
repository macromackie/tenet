/** Extracting a contract's scope from a `<scope>/.contracts/<name>/CONTRACT.md` path. */
import { Option } from 'effect';
import { CONTRACT_FILE } from '../document/index.mts';
import { CONTRACTS_DIRECTORY } from '../settings/index.mts';

/** Input of `findContractScope`. */
type FindContractScopeInput = Readonly<{ path: string }>;

const MINIMUM_CONTRACT_SEGMENTS = 3;

/**
 * Returns the scope of `<scope>/.contracts/<name>/CONTRACT.md` (empty string at root) when there is no enclosing
 * `.contracts` folder in `<scope>`, else `Option.none()`.
 */
export function findContractScope({ path }: FindContractScopeInput): Option.Option<string> {
  const parts = path.split('/');

  if (parts.length < MINIMUM_CONTRACT_SEGMENTS) {
    return Option.none();
  }

  const file = parts.at(-1);
  const contractsFolder = parts.at(-MINIMUM_CONTRACT_SEGMENTS);
  const scopeParts = parts.slice(0, -MINIMUM_CONTRACT_SEGMENTS);

  if (file !== CONTRACT_FILE || contractsFolder !== CONTRACTS_DIRECTORY || scopeParts.includes(CONTRACTS_DIRECTORY)) {
    return Option.none();
  }

  const scope = scopeParts.join('/');

  return Option.some(scope);
}
