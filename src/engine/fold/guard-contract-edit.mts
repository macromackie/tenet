/** Guarding contract edits against modifying or dropping stated or pack clauses. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import {
  buildIoProblem,
  type Clause,
  CONTRACT_FILE,
  type ContractChange,
  parseContractDocument,
  type Source,
} from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import { showProjectPath } from '../context/index.mts';
import { buildDocumentFailure, buildProtocolFailure } from '../failure/index.mts';
import type { ContractEvent } from './types.mts';

/** Clause sources that workers may never modify or drop. */
const PROTECTED_SOURCES: ReadonlySet<Source['type']> = new Set(['pack', 'stated']);

/** Sentence and source of a clause before replacement or removal. */
export type BeforeClause = Readonly<{ sentence: string; source: Source }>;

/** Input of `guardContractEdit`. */
type GuardContractEditInput = Readonly<{ directory: string; edit: ContractEvent; root: string }>;

type ExtractTargetIdInput = Readonly<{ change: ContractChange }>;
type CheckClauseGuardInput = Readonly<{ clause: Clause; directory: string; root: string }>;
type ReadDocumentInput = Readonly<{ path: string; root: string }>;
type ParseReadInput = Readonly<{ path: string; text: string }>;

function extractTargetClauseId({ change }: ExtractTargetIdInput): Option.Option<string> {
  if ('drop_clause' in change) {
    return Option.some(change.drop_clause.id);
  }

  if ('replace_clause' in change) {
    return Option.some(change.replace_clause.id);
  }

  return Option.none();
}

function parseClauses({ path, text }: ParseReadInput): Result.Result<readonly Clause[], Failure> {
  const parsed = parseContractDocument({ path, text });

  if (Result.isFailure(parsed)) {
    const failure = buildDocumentFailure({ problem: parsed.failure });

    return Result.fail(failure);
  }

  return Result.succeed(parsed.success.clauses);
}

async function readExistingClauses({ path, root }: ReadDocumentInput): Promise<Result.Result<readonly Clause[], Failure>> {
  const disk = join(root, path);

  async function readText(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const read = await settle({ run: readText });

  if (Result.isFailure(read)) {
    const problem = buildIoProblem({ error: read.failure, path });
    const failure = buildDocumentFailure({ problem });

    return Result.fail(failure);
  }

  return parseClauses({ path, text: read.success });
}

function buildProtectedFailure({ clause, directory, root }: CheckClauseGuardInput): Failure {
  const fullDir = join(root, directory);
  const shownDir = showProjectPath({ path: fullDir, root });
  const quotedType = JSON.stringify(clause.source.type);
  const quotedSentence = JSON.stringify(clause.sentence);
  const quotedDir = JSON.stringify(shownDir);
  const message = `The worker tried to change the ${quotedType} clause ${quotedSentence} of ${quotedDir}. Only a person changes a stated clause, and only a pack update changes a pack clause.`;

  return buildProtocolFailure({ message });
}

function checkProtectedClause({
  clause,
  directory,
  root,
}: CheckClauseGuardInput): Result.Result<Option.Option<BeforeClause>, Failure> {
  if (PROTECTED_SOURCES.has(clause.source.type)) {
    const failure = buildProtectedFailure({ clause, directory, root });

    return Result.fail(failure);
  }

  const before = Option.some<BeforeClause>({ sentence: clause.sentence, source: clause.source });

  return Result.succeed(before);
}

type CheckLocatedInput = Readonly<{ clauses: readonly Clause[]; directory: string; root: string; targetId: string }>;

function checkLocatedClause({
  clauses,
  directory,
  root,
  targetId,
}: CheckLocatedInput): Result.Result<Option.Option<BeforeClause>, Failure> {
  const clause = clauses.find((found) => found.id === targetId);

  if (clause === undefined) {
    const none = Option.none<BeforeClause>();

    return Result.succeed(none);
  }

  return checkProtectedClause({ clause, directory, root });
}

/** Verifies an edit does not modify or drop a stated or pack clause, returning the prior clause info when applicable. */
export async function guardContractEdit({
  directory,
  edit,
  root,
}: GuardContractEditInput): Promise<Result.Result<Option.Option<BeforeClause>, Failure>> {
  const targetId = extractTargetClauseId({ change: edit.change });

  if (Option.isNone(targetId)) {
    const none = Option.none<BeforeClause>();

    return Result.succeed(none);
  }

  const clausesResult = await readExistingClauses({ path: `${directory}/${CONTRACT_FILE}`, root });

  if (Result.isFailure(clausesResult)) {
    return Result.fail(clausesResult.failure);
  }

  return checkLocatedClause({ clauses: clausesResult.success, directory, root, targetId: targetId.value });
}
