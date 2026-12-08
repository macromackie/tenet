/** A pack contract synced into a fresh project, laid out as `tenet scan` lays it out. */
import { cp, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Result } from 'effect';
import { settle } from '../cases/index.mts';
import type { PackContract, Synced } from './types.mts';

/** Input of `syncContract`. */
type SyncContractInput = { readonly contract: PackContract };

/** A synced project and what removes it. */
type SyncedProject = Synced & { readonly dispose: () => Promise<void> };

type IsFolderInput = { readonly folder: string };

type CopyAssetsInput = { readonly contract: PackContract; readonly target: string };

type CopyFolderInput = { readonly from: string; readonly to: string };

/** Whether a folder exists. */
async function isFolder({ folder }: IsFolderInput): Promise<boolean> {
  async function isDirectory(): Promise<boolean> {
    const stats = await stat(folder);

    return stats.isDirectory();
  }

  const found = await settle({ run: isDirectory });

  return Result.getOrElse(found, () => false);
}

/** Copies a folder byte for byte. */
async function copyFolder({ from, to }: CopyFolderInput): Promise<void> {
  await cp(from, to, { recursive: true });
}

/** Input of `copyChecks`: the contract and its target folder, as for `copyAssets`. */
type CopyChecksInput = CopyAssetsInput;

/** Copies the shipped checks, and the pack's `lib/` into `assets/checks/lib/`. */
async function copyChecks({ contract, target }: CopyChecksInput): Promise<void> {
  const checks = join(contract.folder, 'assets/checks');
  const lib = join(contract.pack.folder, 'lib');
  const targetChecks = join(target, 'assets/checks');
  const targetLib = join(targetChecks, 'lib');

  await copyFolder({ from: checks, to: targetChecks });
  await copyFolder({ from: lib, to: targetLib });
}

/** A new empty project folder in the system's temporary folder. */
async function makeRoot(): Promise<string> {
  const temp = tmpdir();
  const prefix = join(temp, 'tenet-pack-exam-');

  return await mkdtemp(prefix);
}

/**
 * Copies the shipped checks and cases byte for byte. A contract with checks gets the pack's `lib/` in
 * `assets/checks/lib/`, so it needs nothing outside its own folder.
 */
async function copyAssets({ contract, target }: CopyAssetsInput): Promise<void> {
  const checks = join(contract.folder, 'assets/checks');
  const hasChecks = await isFolder({ folder: checks });
  const cases = join(contract.folder, 'assets/cases');

  const targetCases = join(target, 'assets/cases');

  await copyFolder({ from: cases, to: targetCases });

  if (hasChecks) {
    await copyChecks({ contract, target });
  }
}

/**
 * Writes the contract into `.contracts/<name>/` of a new temporary project: its `CONTRACT.md` with the `pack` key,
 * its checks with the pack's `lib/`, and its cases. The receipt is not copied, because the exam writes it.
 */
export async function syncContract({ contract }: SyncContractInput): Promise<SyncedProject> {
  const root = await makeRoot();
  const directory = `.contracts/${contract.name}`;
  const target = join(root, directory);
  const documentPath = join(target, 'CONTRACT.md');

  async function dispose(): Promise<void> {
    await rm(root, { force: true, recursive: true });
  }

  await mkdir(target, { recursive: true });
  await writeFile(documentPath, contract.document);
  await copyAssets({ contract, target });

  return { directory, dispose, document: contract.document, root };
}
