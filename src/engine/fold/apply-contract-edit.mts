/** Applying `contract` events from a job to disk while enforcing placement and source-rank guards. */
import { Option, Result } from 'effect';
import {
  buildContractDirectory,
  CONTRACT_FILE,
  CONTRACTS_DIRECTORY,
  type ContractChange,
  isContractName,
  parseContractDocument,
  type Source,
  writeContractChange,
} from '../../contracts/index.mts';
import type { ClauseEdit } from '../../report/index.mts';
import { showStateDirectory } from '../context/index.mts';
import { countItems } from '../count-items.mts';
import { buildDocumentFailure, buildProtocolFailure } from '../failure/index.mts';
import { type BeforeClause, guardContractEdit } from './guard-contract-edit.mts';
import type { ContractEvent, FoldHandle } from './types.mts';

/** Path segments never allowed inside a created contract's scope folder. */
const REFUSED_SCOPE_SEGMENTS: ReadonlySet<string> = new Set(['.', '..', CONTRACTS_DIRECTORY]);

const SOURCE_ARTICLES = {
  derived: 'a derived',
  observed: 'an observed',
  pack: 'a pack',
  stated: 'a stated',
} as const;

/** Input of `applyContractEdit`. */
type ApplyContractEditInput = Readonly<{ edit: ContractEvent; fold: FoldHandle }>;

type PlaceContractInput = Readonly<{ created: string; directory: string; fold: FoldHandle; name: string }>;
type ReportPlacementInput = Readonly<{ directory: string; fold: FoldHandle; name: string }>;
type StripPrivatePrefixInput = Readonly<{ directory: string; fold: FoldHandle }>;
type StripSlashInput = Readonly<{ text: string }>;
type ExtractScopeInput = Readonly<{ created: string; inside: string }>;
type CountClausesInput = Readonly<{ document: string; path: string }>;
type DescribeEditInput = Readonly<{ before: Option.Option<BeforeClause>; change: ContractChange }>;
type SourceInput = Readonly<{ source: Source }>;
type ApplyGuardedInput = Readonly<{ directory: string; edit: ContractEvent; fold: FoldHandle }>;

type RecordEditInput = Readonly<{
  before: Option.Option<BeforeClause>;
  directory: string;
  document: string;
  edit: ContractEvent;
  fold: FoldHandle;
}>;

function describeSourceWithArticle({ source }: SourceInput): string {
  return SOURCE_ARTICLES[source.type];
}

function stripPrivatePrefix({ directory, fold }: StripPrivatePrefixInput): Option.Option<string> {
  if (!fold.context.project.isPrivate) {
    return Option.some(directory);
  }

  const stateDir = showStateDirectory({ context: fold.context });
  const privatePrefix = `${stateDir}/private/`;

  if (directory.startsWith(privatePrefix)) {
    const rest = directory.slice(privatePrefix.length);

    return Option.some(rest);
  }

  return Option.none();
}

function stripTrailingSlash({ text }: StripSlashInput): string {
  if (text.endsWith('/')) {
    return text.slice(0, -1);
  }

  return text;
}

function extractScope({ created, inside }: ExtractScopeInput): Option.Option<string> {
  const suffix = `${CONTRACTS_DIRECTORY}/${created}`;

  if (!inside.endsWith(suffix)) {
    return Option.none();
  }

  const rawPrefix = inside.slice(0, inside.length - suffix.length);
  const scope = stripTrailingSlash({ text: rawPrefix });

  if (scope.startsWith('/') || scope.split('/').some((part) => REFUSED_SCOPE_SEGMENTS.has(part))) {
    return Option.none();
  }

  return Option.some(scope);
}

function reportBadPlacement({ directory, fold, name }: ReportPlacementInput): void {
  const expected = buildContractDirectory({ name, project: fold.context.project, scope: '<scope>' });
  const quotedName = JSON.stringify(name);
  const quotedDir = JSON.stringify(directory);
  const message = `The worker asked to create the contract ${quotedName} at ${quotedDir}, which is not \`${expected}\`.`;
  const failure = buildProtocolFailure({ message });

  fold.fail({ failure });
}

function placeContract({ created, directory, fold, name }: PlaceContractInput): Option.Option<string> {
  const inside = stripPrivatePrefix({ directory, fold });
  const scope = Option.flatMap(inside, (value) => extractScope({ created, inside: value }));

  if (Option.isSome(scope)) {
    const placed = buildContractDirectory({ name, project: fold.context.project, scope: scope.value });

    if (placed === directory && created === name && isContractName({ name })) {
      return Option.some(placed);
    }
  }

  reportBadPlacement({ directory, fold, name });

  return Option.none();
}

function describeExistingEdit({ before, change }: DescribeEditInput): Readonly<{ clause?: ClauseEdit; what: string }> {
  if ('add_clause' in change) {
    return { what: 'added the clause' };
  }

  if ('drop_clause' in change) {
    return { what: 'dropped a clause' };
  }

  if ('replace_clause' in change) {
    const previous = Option.getOrElse(before, () => ({ sentence: '', source: change.replace_clause.source }));
    const edited: ClauseEdit = { after: change.replace_clause.sentence, before: previous.sentence };
    const sourcePhrase = describeSourceWithArticle({ source: previous.source });

    return { clause: edited, what: `changed ${sourcePhrase} clause` };
  }

  return { what: 'changed what it governs' };
}

function countDocumentClauses({ document, path }: CountClausesInput): number {
  const parsed = parseContractDocument({ path, text: document });

  if (Result.isSuccess(parsed)) {
    return parsed.success.clauses.length;
  }

  return 0;
}

type RecordUpdatedContractInput = Readonly<{
  before: Option.Option<BeforeClause>;
  edit: ContractEvent;
  fold: FoldHandle;
  path: string;
}>;

function recordUpdatedContract({ before, edit, fold, path }: RecordUpdatedContractInput): void {
  const described = describeExistingEdit({ before, change: edit.change });

  if (described.clause === undefined) {
    fold.record({ action: 'updated', path, what: described.what });

    return;
  }

  fold.record({ action: 'updated', clause: described.clause, path, what: described.what });
}

function recordContractEdit({ before, directory, document, edit, fold }: RecordEditInput): void {
  const path = `${directory}/${CONTRACT_FILE}`;
  const isCreated = 'create' in edit.change || fold.hasCreatedPath({ path });

  if (isCreated) {
    const clauseCount = countDocumentClauses({ document, path });
    const counted = countItems({ noun: 'clause', number: clauseCount });

    fold.record({ action: 'created', path, what: `drafted ${counted}` });

    return;
  }

  recordUpdatedContract({ before, edit, fold, path });
}

function findTargetDirectory({ edit, fold }: ApplyContractEditInput): Option.Option<string> {
  if ('create' in edit.change) {
    return placeContract({
      created: edit.change.create.name,
      directory: edit.change.create.dir,
      fold,
      name: edit.name,
    });
  }

  return fold.findDirectory({ name: edit.name });
}

type WriteAndRecordInput = Readonly<{
  before: Option.Option<BeforeClause>;
  directory: string;
  edit: ContractEvent;
  fold: FoldHandle;
  root: string;
}>;

async function writeAndRecord({ before, directory, edit, fold, root }: WriteAndRecordInput): Promise<void> {
  const written = await writeContractChange({ change: edit.change, directory, root });

  if (Result.isSuccess(written)) {
    recordContractEdit({ before, directory, document: written.success, edit, fold });

    return;
  }

  const failure = buildDocumentFailure({ problem: written.failure });

  fold.fail({ failure });
}

async function applyGuardedChange({ directory, edit, fold }: ApplyGuardedInput): Promise<void> {
  const { root } = fold.context.project;
  const guarded = await guardContractEdit({ directory, edit, root });

  if (Result.isFailure(guarded)) {
    fold.fail({ failure: guarded.failure });

    return;
  }

  await writeAndRecord({ before: guarded.success, directory, edit, fold, root });
  fold.setDirectory({ directory, name: edit.name });
  fold.markContractTouched({ name: edit.name });
}

/** Applies one `contract` event to disk via `writeContractChange`, refusing forbidden edits. */
export async function applyContractEdit({ edit, fold }: ApplyContractEditInput): Promise<void> {
  if (fold.command === 'ask') {
    const quoted = JSON.stringify(edit.name);
    const message = `The worker tried to change the contract ${quoted} in a job that never changes a contract.`;
    const failure = buildProtocolFailure({ message });

    fold.fail({ failure });

    return;
  }

  const placed = findTargetDirectory({ edit, fold });

  if (Option.isNone(placed)) {
    return;
  }

  await applyGuardedChange({ directory: placed.value, edit, fold });
}
