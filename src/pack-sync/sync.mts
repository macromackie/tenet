/** One-way sync of a validated pack list into a project's root `.contracts/` (or private) folder. */
import { join } from 'node:path';
import { Effect } from 'effect';
import { CONTRACTS_DIRECTORY, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY } from '../cases/index.mts';
import { IO_CONCURRENCY } from './constants.mts';
import { hasContractFile, isPackFollowed, readLocalContracts, removeContract, writePackContract } from './files/index.mts';
import { writePackTable } from './pack-table.mts';
import {
  type ApplicableContract,
  detectPacks,
  isFilePackExempt,
  listApplicableContracts,
  readLocalConfig,
  resolveUsedPacks,
} from './parse/index.mts';
import type { ConfigChange, ExistingContract, Pack, PackConfig, PackContract, PackSync, PackSyncInput, RemovedContract } from './types.mts';

/** Input of `syncCatalog`. */
type SyncCatalogInput = { readonly input: PackSyncInput; readonly packs: readonly Pack[] };

type TargetDirInput = { readonly isPrivate: boolean; readonly name: string; readonly privateRoot?: string; readonly root: string };
type FollowedInput = { readonly contract: ExistingContract };
type ChoosePacksInput = { readonly exemptGlobs: readonly string[]; readonly files: readonly string[]; readonly isPrivate: boolean; readonly packs: readonly Pack[]; readonly root: string; readonly table: PackConfig };
type ChosenPacks = { readonly chosen: readonly Pack[]; readonly config: ConfigChange; readonly configured: readonly string[] };
type PlaceInput = { readonly contract: PackContract; readonly directory: string; readonly existing: readonly ExistingContract[]; readonly pack: Pack; readonly root: string };
type UpdateExistingInput = { readonly contract: PackContract; readonly directory: string; readonly found: ExistingContract; readonly pack: Pack; readonly root: string };
type PlaceOutcome = { readonly kind: 'added' | 'kept' | 'unchanged' | 'updated'; readonly name: string };
type RetireInput = { readonly contract: ExistingContract; readonly root: string };
type RetireOutcome = { readonly kept?: string; readonly removed?: RemovedContract };
type ResolveExistingInput = { readonly input: PackSyncInput; readonly isPrivate: boolean };
type StaleListInput = { readonly existing: readonly ExistingContract[]; readonly isPrivate: boolean; readonly privateRoot?: string; readonly root: string; readonly wantedNames: ReadonlySet<string> };
type BuildDirInput = { readonly input: PackSyncInput; readonly isPrivate: boolean; readonly name: string };
type BuildStaleInput = { readonly existing: readonly ExistingContract[]; readonly input: PackSyncInput; readonly isPrivate: boolean; readonly wantedNames: ReadonlySet<string> };
type ApplyInput = { readonly applicable: readonly ApplicableContract[]; readonly existing: readonly ExistingContract[]; readonly input: PackSyncInput; readonly isPrivate: boolean; readonly selection: ChosenPacks };
type BuildSummaryInput = { readonly placed: readonly PlaceOutcome[]; readonly retired: readonly RetireOutcome[]; readonly selection: ChosenPacks };
type SortRemovedInput = { readonly removed: readonly RemovedContract[] };

/** Build the target directory for a synced contract (`root/.contracts/<name>` or private directory). */
function buildTargetDirectory({ isPrivate, name, privateRoot, root }: TargetDirInput): string {
  if (isPrivate) {
    const defaultPrivate = join(root, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY);

    if (privateRoot !== undefined) {
      return join(privateRoot, name);
    }

    return join(defaultPrivate, name);
  }

  return `${CONTRACTS_DIRECTORY}/${name}`;
}

/** Tell whether an existing contract on disk still follows its pack. */
function isFollowed({ contract }: FollowedInput): boolean {
  return contract.receipt !== undefined && isPackFollowed({ document: contract.document, receipt: contract.receipt });
}

/** Choose packs from `tenet.toml`'s `use` or detect them and update `tenet.toml` when appropriate. */
async function selectPacks({ exemptGlobs, files, isPrivate, packs, root, table }: ChoosePacksInput): Promise<ChosenPacks> {
  const openFiles = files.filter((file) => !isFilePackExempt({ exemptGlobs, file, packExempt: table.exempt }));
  const uses = table.uses ?? detectPacks({ files: openFiles, packs });
  const chosen = resolveUsedPacks({ exempt: table.exempt, packs, uses });

  if (table.uses === undefined && !isPrivate && uses.length > 0) {
    const config = await writePackTable({ root, uses });

    return { chosen, config, configured: [...uses] };
  }

  return { chosen, config: 'unchanged', configured: [] };
}

/** Update or keep an already-loaded contract that still applies. */
async function updateLoadedContract({ contract, directory, found, pack, root }: UpdateExistingInput): Promise<PlaceOutcome> {
  if (found.directory !== directory || !isFollowed({ contract: found })) {
    return { kind: 'kept', name: contract.name };
  }

  const result = await writePackContract({ contract, directory, pack, root });

  if (result === 'changed') {
    return { kind: 'updated', name: contract.name };
  }

  return { kind: 'unchanged', name: contract.name };
}

/** Add, update, or keep one applicable pack contract and report its outcome. */
async function syncOneContract({ contract, directory, existing, pack, root }: PlaceInput): Promise<PlaceOutcome> {
  const found = existing.find((entry) => entry.name === contract.name);

  if (found !== undefined) {
    return await updateLoadedContract({ contract, directory, found, pack, root });
  }

  const hasFile = await hasContractFile({ directory, root });

  if (hasFile) {
    return { kind: 'kept', name: contract.name };
  }

  await writePackContract({ contract, directory, pack, root });

  return { kind: 'added', name: contract.name };
}

/** Remove or keep one existing pack contract that no longer applies. */
async function removeOneContract({ contract, root }: RetireInput): Promise<RetireOutcome> {
  if (!isFollowed({ contract })) {
    return { kept: contract.name };
  }

  const keepNotes = contract.notes !== undefined && contract.notes.trim().length > 0;

  await removeContract({ directory: contract.directory, keepNotes, root });

  if (keepNotes) {
    return { removed: { name: contract.name, notes: contract.directory } };
  }

  return { removed: { name: contract.name } };
}

/** Sort `removed` entries by contract name in UTF-16 code-unit order. */
function sortRemoved({ removed }: SortRemovedInput): readonly RemovedContract[] {
  const pairs = removed.map((item) => [item.name, item] as const);
  const removedEntries = new Map(pairs);
  const sortedNames = [...removedEntries.keys()].toSorted();

  return sortedNames.flatMap((name) => {
    const found = removedEntries.get(name);

    if (found === undefined) {
      return [];
    }

    return [found];
  });
}

/** Load existing contracts from `input.contracts` or from disk. */
async function readExistingContracts({ input, isPrivate }: ResolveExistingInput): Promise<readonly ExistingContract[]> {
  if (input.contracts !== undefined) {
    return input.contracts;
  }

  if (input.privateRoot === undefined) {
    return await readLocalContracts({ isPrivate, root: input.root });
  }

  return await readLocalContracts({ isPrivate, privateRoot: input.privateRoot, root: input.root });
}

/** Find existing root/private pack contracts that are no longer in `wantedNames`. */
function listStaleContracts({ existing, isPrivate, privateRoot, root, wantedNames }: StaleListInput): readonly ExistingContract[] {
  function readTargetDir(name: string): string {
    if (privateRoot === undefined) {
      return buildTargetDirectory({ isPrivate, name, root });
    }

    return buildTargetDirectory({ isPrivate, name, privateRoot, root });
  }

  return existing.filter((contract) => {
    const targetDir = readTargetDir(contract.name);

    return contract.pack !== undefined && contract.directory === targetDir && !wantedNames.has(contract.name);
  });
}

/** Assemble the sorted `PackSync` report from placement and retirement outcomes. */
function buildSyncSummary({ placed, retired, selection }: BuildSummaryInput): PackSync {
  const added = placed.filter((item) => item.kind === 'added').map((item) => item.name).toSorted();
  const updated = placed.filter((item) => item.kind === 'updated').map((item) => item.name).toSorted();
  const keptPlaced = placed.filter((item) => item.kind === 'kept').map((item) => item.name);

  const keptRetired = retired.flatMap((item) => {
    if (item.kept === undefined) {
      return [];
    }

    return [item.kept];
  });

  const removedList = retired.flatMap((item) => {
    if (item.removed === undefined) {
      return [];
    }

    return [item.removed];
  });

  const kept = [...keptPlaced, ...keptRetired].toSorted();
  const removed = sortRemoved({ removed: removedList });

  return { added, config: selection.config, configured: selection.configured, kept, removed, updated };
}

/** Build a `TargetDirInput` with optional `privateRoot` forwarded cleanly. */
function buildDirInput({ input, isPrivate, name }: BuildDirInput): TargetDirInput {
  if (input.privateRoot === undefined) {
    return { isPrivate, name, root: input.root };
  }

  return { isPrivate, name, privateRoot: input.privateRoot, root: input.root };
}

/** Build `StaleListInput` with optional `privateRoot` forwarded cleanly. */
function buildStaleInput({ existing, input, isPrivate, wantedNames }: BuildStaleInput): StaleListInput {
  if (input.privateRoot === undefined) {
    return { existing, isPrivate, root: input.root, wantedNames };
  }

  return { existing, isPrivate, privateRoot: input.privateRoot, root: input.root, wantedNames };
}

/** Run placement and retirement for all contracts and assemble the sorted `PackSync` summary. */
async function applyContractChanges({ applicable, existing, input, isPrivate, selection }: ApplyInput): Promise<PackSync> {
  const applicableNames = applicable.map(({ contract }) => contract.name);
  const wantedNames = new Set(applicableNames);

  const placeEffect = Effect.forEach(
    applicable,
    ({ contract, pack }) =>
      Effect.promise(async () => {
        const dirInput = buildDirInput({ input, isPrivate, name: contract.name });
        const directory = buildTargetDirectory(dirInput);

        return await syncOneContract({ contract, directory, existing, pack, root: input.root });
      }),
    { concurrency: IO_CONCURRENCY },
  );

  const placed = await Effect.runPromise(placeEffect);
  const staleInput = buildStaleInput({ existing, input, isPrivate, wantedNames });
  const stale = listStaleContracts(staleInput);

  const retireEffect = Effect.forEach(
    stale,
    (contract) => Effect.promise(async () => await removeOneContract({ contract, root: input.root })),
    { concurrency: IO_CONCURRENCY },
  );

  const retired = await Effect.runPromise(retireEffect);

  return buildSyncSummary({ placed, retired, selection });
}

/** Sync `packs` into a project according to `input`. */
export async function syncCatalog({ input, packs }: SyncCatalogInput): Promise<PackSync> {
  const isPrivate = input.isPrivate ?? false;
  const config = input.config ?? (await readLocalConfig({ root: input.root }));
  const table: PackConfig = config.pack ?? { exempt: [] };
  const selection = await selectPacks({ exemptGlobs: config.exempt, files: input.files, isPrivate, packs, root: input.root, table });
  const existing = await readExistingContracts({ input, isPrivate });
  const applicable = listApplicableContracts({ chosen: selection.chosen, exemptGlobs: config.exempt, files: input.files, packExempt: table.exempt });

  return await applyContractChanges({ applicable, existing, input, isPrivate, selection });
}
