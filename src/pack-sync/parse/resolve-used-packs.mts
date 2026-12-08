/** Resolving `use` pack references and validating `[[pack.exempt]]` contract names. */
import { buildSyncError } from '../build-sync-error.mts';
import { CONFIG_FILE, NOT_FOUND } from '../constants.mts';
import type { Pack, PackExempt } from '../types.mts';

/** Input of `resolveUsedPacks`. */
type ResolveUsedPacksInput = {
  readonly exempt: readonly PackExempt[];
  readonly packs: readonly Pack[];
  readonly uses: readonly string[];
};

type ResolveOneInput = { readonly packs: readonly Pack[]; readonly reference: string };
type SplitRefInput = { readonly reference: string };
type ShippedInput = { readonly contractName: string; readonly resolved: readonly Pack[] };

/** Split `<name>@<version>` into name and version, throwing when `@` is absent. */
function splitReference({ reference }: SplitRefInput): { readonly name: string; readonly version: string } {
  const at = reference.indexOf('@');

  if (at === NOT_FOUND) {
    const message = `the pack ${JSON.stringify(reference)} is not written \`<pack>@<version>\``;

    throw buildSyncError({ problem: { message, path: CONFIG_FILE } });
  }

  return { name: reference.slice(0, at), version: reference.slice(at + 1) };
}

type FailVersionInput = { readonly found: Pack; readonly name: string; readonly version: string };

/** Throw a version mismatch error naming the carried pack reference. */
function failVersionMismatch({ found, name, version }: FailVersionInput): never {
  const carriedRef = JSON.stringify(`${found.name}@${found.version}`);
  const message = `the pack ${JSON.stringify(name)} has no version ${JSON.stringify(version)}; this binary carries ${carriedRef}`;

  throw buildSyncError({
    problem: { help: 'Change `use` in tenet.toml to a version this binary carries.', message, path: CONFIG_FILE },
  });
}

/** Resolve one `<name>@<version>` reference against `packs`, naming carried versions on error. */
function resolveOnePack({ packs, reference }: ResolveOneInput): Pack {
  const { name, version } = splitReference({ reference });
  const found = packs.find((pack) => pack.name === name);

  if (found === undefined) {
    const refs = packs.map((pack) => `${pack.name}@${pack.version}`);
    const carried = JSON.stringify(refs);
    const message = `there is no pack ${JSON.stringify(name)}; this binary carries ${carried}`;

    throw buildSyncError({ problem: { message, path: CONFIG_FILE } });
  }

  if (found.version !== version) {
    failVersionMismatch({ found, name, version });
  }

  return found;
}

/** Tell whether any pack in `resolved` ships a contract named `contractName`. */
function isContractShipped({ contractName, resolved }: ShippedInput): boolean {
  return resolved.some((pack) => pack.contracts.some((contract) => contract.name === contractName));
}

/** Resolve every pack reference in `uses` and validate that every named `[[pack.exempt]]` contract exists in them. */
export function resolveUsedPacks({ exempt, packs, uses }: ResolveUsedPacksInput): readonly Pack[] {
  const resolved = uses.map((reference) => resolveOnePack({ packs, reference }));

  for (const entry of exempt) {
    if (entry.contract === undefined) {
      continue;
    }

    if (!isContractShipped({ contractName: entry.contract, resolved })) {
      const message = `the [[pack.exempt]] entry for ${JSON.stringify(entry.path)} names the contract ${JSON.stringify(entry.contract)}, which no pack in \`use\` ships`;

      throw buildSyncError({
        problem: { help: 'Name a contract of a pack in `use`, or remove `contract` from the entry.', message, path: CONFIG_FILE },
      });
    }
  }

  return resolved;
}
