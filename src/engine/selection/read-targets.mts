/** Parsing CLI target arguments into contract names and existing project-relative paths. */
import { join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import type { ProjectInventory } from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import { hasDiskFile, type ProjectContext, resolveRelativePath } from '../context/index.mts';
import { buildFailure } from '../failure/index.mts';
import type { Targets } from './types.mts';

const TARGET_CONCURRENCY = 4;

/** Input of `readTargets`. */
type ReadTargetsInput = Readonly<{
  context: ProjectContext;
  loaded: ProjectInventory;
  targets: readonly string[];
}>;

type ResolveOneTargetInput = Readonly<{
  context: ProjectContext;
  loaded: ProjectInventory;
  target: string;
}>;

type TargetMatch =
  | Readonly<{ kind: 'name'; value: string }>
  | Readonly<{ kind: 'path'; value: string }>;

type CollectTargetsInput = Readonly<{ outcomes: readonly Result.Result<TargetMatch, Failure>[] }>;
type ResolvePathTargetInput = Readonly<{ context: ProjectContext; target: string }>;

async function resolvePathTarget({ context, target }: ResolvePathTargetInput): Promise<Option.Option<string>> {
  const relative = resolveRelativePath({ argument: target, context });

  if (Option.isNone(relative)) {
    return Option.none();
  }

  const disk = join(context.project.root, relative.value);
  const exists = await hasDiskFile({ path: disk });

  if (!exists) {
    return Option.none();
  }

  return relative;
}

async function resolveOneTarget({ context, loaded, target }: ResolveOneTargetInput): Promise<Result.Result<TargetMatch, Failure>> {
  if (loaded.contracts.some((contract) => contract.name === target)) {
    return Result.succeed({ kind: 'name', value: target });
  }

  const existing = await resolvePathTarget({ context, target });

  if (Option.isSome(existing)) {
    return Result.succeed({ kind: 'path', value: existing.value });
  }

  const quoted = JSON.stringify(target);
  const message = `No contract is named ${quoted}, and no project file is at ${quoted}.`;

  const failure = buildFailure({
    code: 'target',
    help: 'Name a contract or a path inside the project. Run `tenet` to see the contracts.',
    message,
  });

  return Result.fail(failure);
}

function collectTargets({ outcomes }: CollectTargetsInput): Result.Result<Targets, Failure> {
  const names = new Set<string>();
  const paths: string[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    if (outcome.success.kind === 'name') {
      names.add(outcome.success.value);
    } else {
      paths.push(outcome.success.value);
    }
  }

  return Result.succeed({ names, paths });
}

/**
 * Interprets each target as a contract name, or else as an existing project path. Fails with `target` when an
 * argument names neither or lies outside the project.
 */
export async function readTargets({ context, loaded, targets }: ReadTargetsInput): Promise<Result.Result<Targets, Failure>> {
  const work = Effect.forEach(
    targets,
    (target) => Effect.promise(async () => await resolveOneTarget({ context, loaded, target })),
    { concurrency: TARGET_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return collectTargets({ outcomes });
}
