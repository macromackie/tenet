/** Reading and validating one discovered `CONTRACT.md` candidate into a full wire `Contract`. */
import type { Stats } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { readNotes, readReceipt } from '../assets/index.mts';
import { CONTRACT_FILE, type Document, DOCUMENT_BYTES, parseContractDocument } from '../document/index.mts';
import { type CompiledExemptions, type CompiledGoverns, compileGoverns } from '../settings/index.mts';
import {
  buildIoProblem,
  type Contract,
  type ContractProblem,
  createProblem,
  type Receipt,
} from '../vocabulary/index.mts';
import { listProjectGovernedFiles } from './governed.mts';
import type { ContractCandidate, Project } from './types.mts';

/** Input of `readOneContract`. */
type ReadOneContractInput = Readonly<{
  candidate: ContractCandidate;
  exemptions: CompiledExemptions;
  files: readonly string[];
  project: Project;
}>;

type ReadRegularTextInput = Readonly<{ disk: string; path: string }>;

type BuildContractInput = Readonly<{
  candidate: ContractCandidate;
  exemptions: CompiledExemptions;
  files: readonly string[];
  path: string;
  project: Project;
  text: string;
}>;

type BuildWireContractInput = Readonly<{
  candidate: ContractCandidate;
  doc: Document;
  exemptions: CompiledExemptions;
  files: readonly string[];
  governs: CompiledGoverns;
  notes: Option.Option<string>;
  receipt: Option.Option<Receipt>;
  text: string;
}>;

async function readTextChecked({ disk, path }: ReadRegularTextInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  async function readUtf8(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const read = await settle({ run: readUtf8 });

  if (Result.isFailure(read)) {
    const problem = buildIoProblem({ error: read.failure, path });

    return Result.fail(problem);
  }

  const present = Option.some(read.success);

  return Result.succeed(present);
}

async function inspectFileMeta({
  disk,
  path,
}: ReadRegularTextInput): Promise<Result.Result<Stats, ContractProblem>> {
  async function inspect(): Promise<Stats> {
    return await lstat(disk);
  }

  const meta = await settle({ run: inspect });

  if (Result.isFailure(meta)) {
    const problem = buildIoProblem({ error: meta.failure, path });

    return Result.fail(problem);
  }

  return Result.succeed(meta.success);
}

async function readRegularDocument({
  disk,
  path,
}: ReadRegularTextInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  const meta = await inspectFileMeta({ disk, path });

  if (Result.isFailure(meta)) {
    return Result.fail(meta.failure);
  }

  if (!meta.success.isFile()) {
    const skipped = Option.none<string>();

    return Result.succeed(skipped);
  }

  if (meta.success.size > DOCUMENT_BYTES) {
    const problem = createProblem({ message: 'the document is larger than 64 KiB', path });

    return Result.fail(problem);
  }

  return await readTextChecked({ disk, path });
}

function buildWireContract({
  candidate,
  doc,
  exemptions,
  files,
  governs,
  notes,
  receipt,
  text,
}: BuildWireContractInput): Contract {
  const packContract = Option.map(doc.pack, () => doc.name);
  const governed = listProjectGovernedFiles({ exemptions, files, governs, packContract, scope: candidate.scope });
  const kindValue = Option.getOrNull(doc.kind);
  const notesValue = Option.getOrNull(notes);
  const packValue = Option.getOrNull(doc.pack);
  const receiptValue = Option.getOrNull(receipt);

  return {
    clauses: doc.clauses,
    description: doc.description,
    dir: candidate.directory,
    document: text,
    governed,
    governs: doc.governs,
    kind: kindValue,
    name: doc.name,
    notes: notesValue,
    pack: packValue,
    receipt: receiptValue,
    scope: candidate.scope,
    title: doc.title,
  };
}

type ReadAssetsAndBuildInput = Readonly<{
  candidate: ContractCandidate;
  doc: Document;
  exemptions: CompiledExemptions;
  files: readonly string[];
  governs: CompiledGoverns;
  project: Project;
  text: string;
}>;

async function readAssetsAndBuild({
  candidate,
  doc,
  exemptions,
  files,
  governs,
  project,
  text,
}: ReadAssetsAndBuildInput): Promise<Result.Result<Option.Option<Contract>, ContractProblem>> {
  const receipt = await readReceipt({ directory: candidate.directory, root: project.root });

  if (Result.isFailure(receipt)) {
    return Result.fail(receipt.failure);
  }

  const notes = await readNotes({ directory: candidate.directory, root: project.root });

  if (Result.isFailure(notes)) {
    return Result.fail(notes.failure);
  }

  const contract = buildWireContract({
    candidate,
    doc,
    exemptions,
    files,
    governs,
    notes: notes.success,
    receipt: receipt.success,
    text,
  });

  const present = Option.some(contract);

  return Result.succeed(present);
}

async function buildContract({
  candidate,
  exemptions,
  files,
  path,
  project,
  text,
}: BuildContractInput): Promise<Result.Result<Option.Option<Contract>, ContractProblem>> {
  const parsed = parseContractDocument({ path, text });

  if (Result.isFailure(parsed)) {
    return Result.fail(parsed.failure);
  }

  const governs = compileGoverns({ globs: parsed.success.governs });

  if (Result.isFailure(governs)) {
    const problem = createProblem({ message: governs.failure.message, path });

    return Result.fail(problem);
  }

  return await readAssetsAndBuild({
    candidate,
    doc: parsed.success,
    exemptions,
    files,
    governs: governs.success,
    project,
    text,
  });
}

/**
 * Loads one contract candidate: skips symlinks and non-regular files (`Option.none()`), or returns the loaded
 * `Contract` or a located `ContractProblem`.
 */
export async function readOneContract({
  candidate,
  exemptions,
  files,
  project,
}: ReadOneContractInput): Promise<Result.Result<Option.Option<Contract>, ContractProblem>> {
  const path = `${candidate.directory}/${CONTRACT_FILE}`;
  const textResult = await readRegularDocument({ disk: candidate.disk, path });

  if (Result.isFailure(textResult)) {
    return Result.fail(textResult.failure);
  }

  if (Option.isNone(textResult.success)) {
    const skipped = Option.none<Contract>();

    return Result.succeed(skipped);
  }

  return await buildContract({ candidate, exemptions, files, path, project, text: textResult.success.value });
}
