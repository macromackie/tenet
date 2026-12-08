/** Discovering and loading every contract of a project into a sorted `ProjectInventory`. */
import { join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { type CompiledExemptions, isPathExempt } from '../settings/index.mts';
import type { Contract, ContractProblem } from '../vocabulary/index.mts';
import { findPrivateCandidates } from './find-private-candidates.mts';
import { findContractScope } from './find-scope.mts';
import { listProjectFiles } from './list-files.mts';
import { readOneContract } from './read-one-contract.mts';
import { sortAndDeduplicateContracts, type SortedContracts } from './sort-contracts.mts';
import type { ContractCandidate, Project, ProjectInventory } from './types.mts';

/** Input of `readProjectContracts`. */
type ReadProjectContractsInput = Readonly<{
  exemptions: CompiledExemptions;
  project: Project;
}>;

type BuildTreeCandidatesInput = Readonly<{
  exemptions: CompiledExemptions;
  files: readonly string[];
  root: string;
}>;

type ReadAllCandidatesInput = Readonly<{
  candidates: readonly ContractCandidate[];
  exemptions: CompiledExemptions;
  files: readonly string[];
  project: Project;
}>;

type BuildOneCandidateInput = Readonly<{
  exemptions: CompiledExemptions;
  file: string;
  root: string;
}>;

type ProjectOnlyInput = Readonly<{ project: Project }>;

const READ_CONCURRENCY = 16;

function buildOneTreeCandidate({ exemptions, file, root }: BuildOneCandidateInput): Option.Option<ContractCandidate> {
  const scope = findContractScope({ path: file });

  if (Option.isNone(scope) || isPathExempt({ exemptions, path: file })) {
    return Option.none();
  }

  const lastSlash = file.lastIndexOf('/');
  const directory = file.slice(0, lastSlash);
  const disk = join(root, file);

  return Option.some({ directory, disk, scope: scope.value });
}

function buildTreeCandidates({ exemptions, files, root }: BuildTreeCandidatesInput): readonly ContractCandidate[] {
  return files.flatMap((file) => {
    const candidate = buildOneTreeCandidate({ exemptions, file, root });

    return Option.toArray(candidate);
  });
}

async function readOptionalPrivateCandidates({
  project,
}: ProjectOnlyInput): Promise<Result.Result<readonly ContractCandidate[], ContractProblem>> {
  if (!project.isPrivate) {
    return Result.succeed([]);
  }

  return await findPrivateCandidates({ project });
}

async function readAllCandidates({
  candidates,
  exemptions,
  files,
  project,
}: ReadAllCandidatesInput): Promise<SortedContracts> {
  const work = Effect.forEach(
    candidates,
    (candidate) => Effect.promise(async () => await readOneContract({ candidate, exemptions, files, project })),
    { concurrency: READ_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);
  const contracts: Contract[] = [];
  const problems: ContractProblem[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      problems.push(outcome.failure);
    } else if (Option.isSome(outcome.success)) {
      contracts.push(outcome.success.value);
    }
  }

  return { contracts, problems };
}

type CollectCandidatesInput = Readonly<{
  exemptions: CompiledExemptions;
  files: readonly string[];
  project: Project;
}>;

async function collectCandidates({
  exemptions,
  files,
  project,
}: CollectCandidatesInput): Promise<Result.Result<readonly ContractCandidate[], ContractProblem>> {
  const treeCandidates = buildTreeCandidates({ exemptions, files, root: project.root });
  const privateResult = await readOptionalPrivateCandidates({ project });

  if (Result.isFailure(privateResult)) {
    return Result.fail(privateResult.failure);
  }

  return Result.succeed([...treeCandidates, ...privateResult.success]);
}

/**
 * Finds and loads every contract of `project` (from the tree, plus `<state>/private/` when `project.isPrivate`).
 * Malformed contracts become located problems without skipping any valid contract; duplicate names report the later one.
 */
export async function readProjectContracts({
  exemptions,
  project,
}: ReadProjectContractsInput): Promise<Result.Result<ProjectInventory, ContractProblem>> {
  const listed = await listProjectFiles({ root: project.root, statePath: project.state.path });

  if (Result.isFailure(listed)) {
    return Result.fail(listed.failure);
  }

  const files = listed.success;
  const candidatesResult = await collectCandidates({ exemptions, files, project });

  if (Result.isFailure(candidatesResult)) {
    return Result.fail(candidatesResult.failure);
  }

  const raw = await readAllCandidates({ candidates: candidatesResult.success, exemptions, files, project });
  const finalized = sortAndDeduplicateContracts(raw);

  return Result.succeed({ contracts: finalized.contracts, files, problems: finalized.problems });
}
